import { BadRequestException, Injectable } from '@nestjs/common';
import { PrismaService } from '../database/prisma.service.js';
import { OutboxService } from './outbox.service.js';
import { Prisma } from '../generated/prisma/client.js';
import { N8NWebhookClient } from './n8n-webhook-client.js';
import type { N8nDeliveryResult } from './n8n-delivery-result.js';
import { toClaimSubmittedEvent } from './to-claim-submitted-event.js';
import type { OutboxDispatchResult } from './outbox-dispatch-result.js';
import type { ClaimSubmittedEvent } from './claim-submitted-event.schema.js';
import { AssessmentOverdueEvent } from './assessment-overdue-event.schema.js';
import { toAssessmentOverdueEvent } from './to-assessment-overdue-event.js';
import { toDecisionRecordedEvent } from './to-decision-recorded-event.js';
import type { DecisionRecordedEvent } from './decision-recorded-event.schema.js';

@Injectable()
export class OutboxDispatcherService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly outbox: OutboxService,
    private readonly n8nClient: N8NWebhookClient,
  ) {}

  async claimNextEvent(referenceTime: Date) {
    if (!this.n8nClient.isConfigured()) return null;

    return this.prisma.$transaction(
      async (tx) => {
        const candidate = await this.outbox.findNextPendingEvent(
          referenceTime,
          tx,
        );

        if (!candidate) return null;

        return await this.outbox.tryClaimEvent(candidate, referenceTime, tx);
      },
      {
        isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
      },
    );
  }

  async completeDelivery(
    eventId: string,
    leaseToken: string,
    httpStatus: number,
    referenceTime: Date,
  ): Promise<boolean> {
    return await this.prisma.$transaction(
      async (tx) => {
        const succeed = await this.outbox.tryMarkDelivered(
          eventId,
          leaseToken,
          referenceTime,
          tx,
        );

        if (!succeed) return false;

        await this.outbox.finishSuccessfulAttempt(
          eventId,
          leaseToken,
          httpStatus,
          referenceTime,
          tx,
        );

        return true;
      },
      {
        isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
      },
    );
  }

  async failDelivery(
    eventId: string,
    leaseToken: string,
    attemptCount: number,
    attemptLimit: number,
    failure: Extract<N8nDeliveryResult, { status: 'failed' }>,
    referenceTime: Date,
  ): Promise<boolean> {
    return await this.prisma.$transaction(
      async (tx) => {
        const succeed = await this.outbox.tryRecordFailure(
          eventId,
          leaseToken,
          attemptCount,
          attemptLimit,
          failure,
          referenceTime,
          tx,
        );

        if (!succeed) return false;

        await this.outbox.finishFailedAttempt(
          eventId,
          leaseToken,
          failure,
          referenceTime,
          tx,
        );

        return true;
      },
      {
        isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
      },
    );
  }

  async recoverNextExpiredEvent(referenceTime: Date): Promise<boolean> {
    return this.prisma.$transaction(
      async (tx) => {
        const candidate = await this.outbox.findNextExpiredEvent(
          referenceTime,
          tx,
        );
        if (!candidate) return false;

        const leaseToken = candidate.leaseToken;
        if (leaseToken === null) {
          throw new Error('Processing event has no lease token');
        }

        const recovered = await this.outbox.tryRecoverExpiredEvent(
          candidate.id,
          leaseToken,
          candidate.attemptCount,
          candidate.attemptLimit,
          referenceTime,
          tx,
        );
        if (!recovered) return false;

        await this.outbox.finishExpiredAttempt(
          candidate.id,
          leaseToken,
          referenceTime,
          tx,
        );
        return true;
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
    );
  }

  async dispatchNext(): Promise<OutboxDispatchResult> {
    if (!this.n8nClient.isConfigured()) {
      return { status: 'disabled' };
    }

    const nextEvent = await this.claimNextEvent(new Date());

    if (nextEvent === null) {
      return {
        status: 'idle',
      };
    }

    const leaseToken = nextEvent.leaseToken;
    if (leaseToken === null) {
      throw new Error('Processing event has no lease token');
    }

    const eventId = nextEvent.id;
    let event:
      ClaimSubmittedEvent | AssessmentOverdueEvent | DecisionRecordedEvent;
    try {
      if (nextEvent.eventType === 'assessment.overdue')
        event = toAssessmentOverdueEvent(nextEvent);
      else if (nextEvent.eventType === 'decision.recorded')
        event = toDecisionRecordedEvent(nextEvent);
      else event = toClaimSubmittedEvent(nextEvent);
    } catch (error) {
      if (!(error instanceof BadRequestException)) throw error;

      const failure: Extract<N8nDeliveryResult, { status: 'failed' }> = {
        status: 'failed',
        httpStatus: null,
        reason: 'invalid_event',
        retryable: false,
      };
      const saved = await this.failDelivery(
        eventId,
        leaseToken,
        nextEvent.attemptCount,
        nextEvent.attemptLimit,
        failure,
        new Date(),
      );
      return saved
        ? { status: 'attempt_failed', eventId, reason: failure.reason }
        : { status: 'lease_lost', eventId };
    }

    const result = await this.n8nClient.send(event);
    switch (result.status) {
      case 'processed': {
        const saved = await this.completeDelivery(
          eventId,
          leaseToken,
          result.httpStatus,
          new Date(),
        );
        return saved
          ? { status: 'delivered', eventId }
          : { status: 'lease_lost', eventId };
      }
      case 'failed': {
        const saved = await this.failDelivery(
          eventId,
          leaseToken,
          nextEvent.attemptCount,
          nextEvent.attemptLimit,
          result,
          new Date(),
        );
        return saved
          ? { status: 'attempt_failed', eventId, reason: result.reason }
          : { status: 'lease_lost', eventId };
      }
      case 'disabled':
        throw new Error('Delivery was disabled after an event was claimed');
    }
  }
}

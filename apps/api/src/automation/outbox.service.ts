import { Injectable } from '@nestjs/common';
import {
  DecisionOutcome,
  OutboxAttemptStatus,
  OutboxEvent,
  OutboxStatus,
  Prisma,
} from '../generated/prisma/client.js';
import { claimSubmittedEventSchema } from './claim-submitted-event.schema.js';
import { assessmentOverdueEventSchema } from './assessment-overdue-event.schema.js';
import { decisionRecordedEventSchema } from './decision-recorded-event.schema.js';
import { randomUUID } from 'node:crypto';
import { DEFAULT_DELIVERY_POLICY } from './automation-policy.js';
import { N8nDeliveryResult } from './n8n-delivery-result.js';
import { getRetryDelayMs } from './retry-delay.js';
import { getOverdueAssessmentFilter } from '../dashboard/overdue-assessment-filter.js';

@Injectable()
export class OutboxService {
  async enqueueClaimSubmitted(
    claimId: string,
    storeId: string,
    occurredAt: Date,
    tx: Prisma.TransactionClient,
  ) {
    const eventType = claimSubmittedEventSchema.shape.type.value;
    return await tx.outboxEvent.create({
      data: {
        claimId,
        eventType,
        schemaVersion: claimSubmittedEventSchema.shape.schemaVersion.value,
        payload: { storeId },
        deduplicationKey: `${eventType}:${claimId}`,
        occurredAt,
      },
    });
  }

  async enqueueDecisionRecorded(
    claimId: string,
    storeId: string,
    decisionId: string,
    outcome: DecisionOutcome,
    occurredAt: Date,
    tx: Prisma.TransactionClient,
  ) {
    const eventType = decisionRecordedEventSchema.shape.type.value;
    return await tx.outboxEvent.create({
      data: {
        claimId,
        eventType,
        schemaVersion: decisionRecordedEventSchema.shape.schemaVersion.value,
        payload: { storeId, decisionId, outcome },
        deduplicationKey: `${eventType}:${decisionId}`,
        occurredAt,
      },
    });
  }

  async enqueueAssessmentOverdue(
    claimId: string,
    storeId: string,
    deadlineAt: Date,
    occurredAt: Date,
    tx: Prisma.TransactionClient,
  ): Promise<boolean> {
    const eventType = assessmentOverdueEventSchema.shape.type.value;
    const result = await tx.outboxEvent.createMany({
      data: {
        claimId,
        eventType,
        schemaVersion: assessmentOverdueEventSchema.shape.schemaVersion.value,
        payload: { storeId, deadlineAt: deadlineAt.toISOString() },
        deduplicationKey: `${eventType}:${claimId}`,
        occurredAt,
      },
      skipDuplicates: true,
    });
    return result.count === 1;
  }

  async findNextPendingEvent(
    referenceTime: Date,
    tx: Prisma.TransactionClient,
  ) {
    return tx.outboxEvent.findFirst({
      where: {
        status: OutboxStatus.PENDING,
        nextAttemptAt: { lte: referenceTime },
        attemptCount: {
          lt: tx.outboxEvent.fields.attemptLimit,
        },
      },
      orderBy: [{ nextAttemptAt: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
    });
  }

  async tryClaimEvent(
    candidate: Pick<OutboxEvent, 'id' | 'attemptCount' | 'attemptLimit'>,
    referenceTime: Date,
    tx: Prisma.TransactionClient,
  ) {
    if (candidate.attemptCount >= candidate.attemptLimit) return null;

    const leaseToken = randomUUID();

    const leaseExpiresAt = new Date(
      referenceTime.getTime() + DEFAULT_DELIVERY_POLICY.leaseMs,
    );

    const updated = await tx.outboxEvent.updateMany({
      where: {
        id: candidate.id,
        status: OutboxStatus.PENDING,
        attemptCount: candidate.attemptCount,
        nextAttemptAt: { lte: referenceTime },
        attemptLimit: candidate.attemptLimit,
      },
      data: {
        status: OutboxStatus.PROCESSING,
        leaseExpiresAt,
        leaseToken,
        attemptCount: { increment: 1 },
      },
    });

    if (updated.count === 0) {
      return null;
    }

    await tx.outboxDeliveryAttempt.create({
      data: {
        eventId: candidate.id,
        attemptNumber: candidate.attemptCount + 1,
        leaseToken,
        startedAt: referenceTime,
      },
    });

    return tx.outboxEvent.findUniqueOrThrow({
      where: {
        id: candidate.id,
      },
    });
  }

  async tryMarkDelivered(
    eventId: string,
    leaseToken: string,
    referenceTime: Date,
    tx: Prisma.TransactionClient,
  ) {
    const updated = await tx.outboxEvent.updateMany({
      where: {
        id: eventId,
        leaseToken,
        status: OutboxStatus.PROCESSING,
        leaseExpiresAt: { gt: referenceTime },
      },
      data: {
        status: OutboxStatus.DELIVERED,
        deliveredAt: referenceTime,
        leaseExpiresAt: null,
        leaseToken: null,
        lastError: null,
      },
    });

    return updated.count === 1;
  }

  async finishSuccessfulAttempt(
    eventId: string,
    leaseToken: string,
    httpStatus: number,
    referenceTime: Date,
    tx: Prisma.TransactionClient,
  ): Promise<void> {
    const updated = await tx.outboxDeliveryAttempt.updateMany({
      where: {
        eventId,
        leaseToken,
        status: OutboxAttemptStatus.STARTED,
      },
      data: {
        status: OutboxAttemptStatus.SUCCEEDED,
        httpStatus,
        finishedAt: referenceTime,
        error: null,
      },
    });

    if (updated.count !== 1) {
      throw new Error('Active delivery attempt not found');
    }
  }

  async tryRecordFailure(
    eventId: string,
    leaseToken: string,
    attemptCount: number,
    attemptLimit: number,
    failure: Extract<N8nDeliveryResult, { status: 'failed' }>,
    referenceTime: Date,
    tx: Prisma.TransactionClient,
  ): Promise<boolean> {
    const shouldRetry = failure.retryable && attemptCount < attemptLimit;

    const updated = await tx.outboxEvent.updateMany({
      where: {
        id: eventId,
        leaseToken,
        attemptCount,
        attemptLimit,
        status: OutboxStatus.PROCESSING,
        leaseExpiresAt: { gt: referenceTime },
      },
      data: {
        status: shouldRetry ? OutboxStatus.PENDING : OutboxStatus.FAILED,
        nextAttemptAt: shouldRetry
          ? new Date(referenceTime.getTime() + getRetryDelayMs(attemptCount))
          : referenceTime,
        lastError: failure.reason,
        leaseExpiresAt: null,
        leaseToken: null,
      },
    });

    return updated.count === 1;
  }

  async finishFailedAttempt(
    eventId: string,
    leaseToken: string,
    failure: Extract<N8nDeliveryResult, { status: 'failed' }>,
    referenceTime: Date,
    tx: Prisma.TransactionClient,
  ): Promise<void> {
    const updated = await tx.outboxDeliveryAttempt.updateMany({
      where: {
        eventId,
        leaseToken,
        status: OutboxAttemptStatus.STARTED,
      },
      data: {
        status: OutboxAttemptStatus.FAILED,
        httpStatus: failure.httpStatus,
        finishedAt: referenceTime,
        error: failure.reason,
      },
    });

    if (updated.count !== 1) {
      throw new Error('Active delivery attempt not found');
    }
  }

  async findNextExpiredEvent(
    referenceTime: Date,
    tx: Prisma.TransactionClient,
  ) {
    return await tx.outboxEvent.findFirst({
      where: {
        status: OutboxStatus.PROCESSING,
        leaseExpiresAt: { lte: referenceTime },
      },
      orderBy: [{ leaseExpiresAt: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
    });
  }

  async tryRecoverExpiredEvent(
    eventId: string,
    leaseToken: string,
    attemptCount: number,
    attemptLimit: number,
    referenceTime: Date,
    tx: Prisma.TransactionClient,
  ): Promise<boolean> {
    const shouldRetry = attemptCount < attemptLimit;
    const updated = await tx.outboxEvent.updateMany({
      where: {
        id: eventId,
        leaseToken,
        attemptCount,
        attemptLimit,
        status: OutboxStatus.PROCESSING,
        leaseExpiresAt: { lte: referenceTime },
      },
      data: {
        status: shouldRetry ? OutboxStatus.PENDING : OutboxStatus.FAILED,
        nextAttemptAt: shouldRetry
          ? new Date(referenceTime.getTime() + getRetryDelayMs(attemptCount))
          : referenceTime,
        leaseToken: null,
        leaseExpiresAt: null,
        lastError: 'lease_expired',
      },
    });

    return updated.count === 1;
  }

  async finishExpiredAttempt(
    eventId: string,
    leaseToken: string,
    referenceTime: Date,
    tx: Prisma.TransactionClient,
  ): Promise<void> {
    const updated = await tx.outboxDeliveryAttempt.updateMany({
      where: {
        eventId,
        leaseToken,
        status: OutboxAttemptStatus.STARTED,
      },
      data: {
        status: OutboxAttemptStatus.LEASE_EXPIRED,
        httpStatus: null,
        finishedAt: referenceTime,
        error: 'lease_expired',
      },
    });

    if (updated.count !== 1) {
      throw new Error('Active delivery attempt not found');
    }
  }

  async findOverdueAssessmentCandidates(
    referenceTime: Date,
    slaHours: number,
    tx: Prisma.TransactionClient,
  ) {
    const where = {
      ...getOverdueAssessmentFilter(referenceTime, slaHours),
      outboxEvents: {
        none: {
          eventType: assessmentOverdueEventSchema.shape.type.value,
        },
      },
    };

    return await tx.claim.findMany({
      where,
      orderBy: [
        {
          createdAt: 'asc',
        },
        { id: 'asc' },
      ],
      take: 50,
      select: {
        id: true,
        createdAt: true,
        purchaseRecord: {
          select: {
            storeId: true,
          },
        },
      },
    });
  }

  async enqueueOverdueAssessmentBatch(
    referenceTime: Date,
    slaHours: number,
    tx: Prisma.TransactionClient,
  ): Promise<number> {
    const batch = await this.findOverdueAssessmentCandidates(
      referenceTime,
      slaHours,
      tx,
    );
    let insertedCount = 0;

    for (const b of batch) {
      const deadlineAt = new Date(b.createdAt.getTime() + slaHours * 3_600_000);

      const canEnqueue = await this.enqueueAssessmentOverdue(
        b.id,
        b.purchaseRecord.storeId,
        deadlineAt,
        referenceTime,
        tx,
      );

      if (canEnqueue) insertedCount += 1;
    }

    return insertedCount;
  }
}

import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../database/prisma.service.js';
import { Prisma } from '../generated/prisma/client.js';

import type { ClaimSubmittedEvent } from './claim-submitted-event.schema.js';
import type { DeliveryConfirmation } from './delivery-confirmation.schema.js';
import { toClaimSubmittedEvent } from './to-claim-submitted-event.js';
import { AssessmentOverdueEvent } from './assessment-overdue-event.schema.js';
import { toAssessmentOverdueEvent } from './to-assessment-overdue-event.js';
import { toDecisionRecordedEvent } from './to-decision-recorded-event.js';
import type { DecisionRecordedEvent } from './decision-recorded-event.schema.js';
import { buildStaffNotificationEmail } from './staff-notification-email.js';

@Injectable()
export class NotificationPreviewService {
  constructor(private readonly prisma: PrismaService) {}

  private async findEventRow(
    eventId: string,
    database: Prisma.TransactionClient = this.prisma,
  ) {
    const row = await database.outboxEvent.findUnique({
      where: { id: eventId },
      select: {
        id: true,
        claimId: true,
        eventType: true,
        schemaVersion: true,
        payload: true,
        occurredAt: true,
      },
    });

    if (row === null) throw new NotFoundException('Automation event not found');

    return row;
  }

  async findSubmissionEvent(
    eventId: string,
    database: Prisma.TransactionClient = this.prisma,
  ): Promise<ClaimSubmittedEvent> {
    return toClaimSubmittedEvent(await this.findEventRow(eventId, database));
  }

  async findAssessmentOverdueEvent(
    eventId: string,
    database: Prisma.TransactionClient = this.prisma,
  ): Promise<AssessmentOverdueEvent> {
    return toAssessmentOverdueEvent(await this.findEventRow(eventId, database));
  }

  async processSubmission(eventId: string): Promise<DeliveryConfirmation> {
    return this.prisma.$transaction(
      async (tx) => {
        const event = await this.findSubmissionEvent(eventId, tx);
        await tx.notificationPreview.createMany({
          data: [
            {
              eventId: event.eventId,
              title: 'Claim submission acknowledgement',
              body: `Development preview only. Claim ${event.data.claimId} was submitted for store ${event.data.storeId}. No customer message was sent.`,
            },
          ],
          skipDuplicates: true,
        });

        const preview = await tx.notificationPreview.findUniqueOrThrow({
          where: {
            eventId: event.eventId,
          },
        });

        const confirmation: DeliveryConfirmation = {
          eventId: event.eventId,
          status: 'processed',
          notificationId: preview.id,
        };

        return confirmation;
      },
      {
        isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
      },
    );
  }

  private async saveStaffPreview(
    event: ClaimSubmittedEvent | DecisionRecordedEvent,
    tx: Prisma.TransactionClient,
  ) {
    const email = buildStaffNotificationEmail(event);
    await tx.notificationPreview.createMany({
      data: [
        {
          eventId: event.eventId,
          title: email.subject,
          body: `${email.text}\n\nClaim path: ${email.claimPath}`,
        },
      ],
      skipDuplicates: true,
    });
    const preview = await tx.notificationPreview.findUniqueOrThrow({
      where: { eventId: event.eventId },
    });
    const confirmation: DeliveryConfirmation = {
      eventId: event.eventId,
      status: 'processed',
      notificationId: preview.id,
    };
    return { confirmation, email };
  }

  async processDecisionRecorded(
    eventId: string,
  ): Promise<DeliveryConfirmation> {
    return this.prisma.$transaction(async (tx) => {
      const event = toDecisionRecordedEvent(
        await this.findEventRow(eventId, tx),
      );
      return (await this.saveStaffPreview(event, tx)).confirmation;
    });
  }

  // Returns content only: n8n performs SMTP delivery after this transaction commits.
  async prepareStaffEmail(eventId: string) {
    return this.prisma.$transaction(async (tx) => {
      const row = await this.findEventRow(eventId, tx);
      if (
        row.eventType !== 'claim.submitted' &&
        row.eventType !== 'decision.recorded'
      )
        throw new BadRequestException('Invalid staff email event');
      const event =
        row.eventType === 'claim.submitted'
          ? toClaimSubmittedEvent(row)
          : toDecisionRecordedEvent(row);
      return this.saveStaffPreview(event, tx);
    });
  }

  async processAssessmentOverdue(
    eventId: string,
  ): Promise<DeliveryConfirmation> {
    return this.prisma.$transaction(
      async (tx) => {
        const event = await this.findAssessmentOverdueEvent(eventId, tx);
        await tx.notificationPreview.createMany({
          data: [
            {
              eventId: event.eventId,
              title: 'Assessment overdue',
              body: `Development preview only. Assessment ${event.data.claimId} was overdue, deadline at ${event.data.deadlineAt} for store ${event.data.storeId}. No customer message was sent.`,
            },
          ],
          skipDuplicates: true,
        });

        const preview = await tx.notificationPreview.findUniqueOrThrow({
          where: {
            eventId: event.eventId,
          },
        });

        const confirmation: DeliveryConfirmation = {
          eventId: event.eventId,
          status: 'processed',
          notificationId: preview.id,
        };

        return confirmation;
      },
      {
        isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
      },
    );
  }
}

import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../database/prisma.service.js';
import { Prisma } from '../generated/prisma/client.js';

import type { ClaimSubmittedEvent } from './claim-submitted-event.schema.js';
import type { DeliveryConfirmation } from './delivery-confirmation.schema.js';
import { toClaimSubmittedEvent } from './to-claim-submitted-event.js';
import { AssessmentOverdueEvent } from './assessment-overdue-event.schema.js';
import { toAssessmentOverdueEvent } from './to-assessment-overdue-event.js';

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

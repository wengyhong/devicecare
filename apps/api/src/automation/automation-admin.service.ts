import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { ListOutboxEventsInput } from './list-outbox-events.schema.js';
import type { ListNotificationPreviewsInput } from './list-notification-previews.schema.js';
import type { StaffAccess } from '../auth/staff-access.service.js';
import { OutboxStatus, StaffRole } from '../generated/prisma/enums.js';
import { PrismaService } from '../database/prisma.service.js';
import { Prisma } from '../generated/prisma/client.js';
import type { RetryOutboxEventInput } from './retry-outbox-event.schema.js';

@Injectable()
export class AutomationAdminService {
  constructor(private readonly prisma: PrismaService) {}

  async findEventAttempts(eventId: string, staff: StaffAccess) {
    if (staff.role !== StaffRole.ADMIN) throw new ForbiddenException();

    return this.prisma.$transaction(
      async (tx) => {
        const event = await tx.outboxEvent.findUnique({
          where: { id: eventId },
          select: {
            id: true,
            attemptCount: true,
            attempts: {
              orderBy: { attemptNumber: 'desc' },
              take: 20,
              select: {
                id: true,
                attemptNumber: true,
                status: true,
                startedAt: true,
                finishedAt: true,
                httpStatus: true,
                error: true,
              },
            },
          },
        });

        if (!event) throw new NotFoundException('Automation event not found');

        return {
          eventId: event.id,
          total: event.attemptCount,
          items: event.attempts,
        };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );
  }

  async listEvents(input: ListOutboxEventsInput, staff: StaffAccess) {
    if (staff.role !== StaffRole.ADMIN) throw new ForbiddenException();

    const where = { status: input.status };

    const [items, total] = await this.prisma.$transaction(
      [
        this.prisma.outboxEvent.findMany({
          where,
          skip: (input.page - 1) * input.pageSize,
          take: input.pageSize,
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          select: {
            id: true,
            claimId: true,
            eventType: true,
            status: true,
            attemptCount: true,
            lastError: true,
            createdAt: true,
            nextAttemptAt: true,
            deliveredAt: true,
          },
        }),
        this.prisma.outboxEvent.count({ where }),
      ],
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );

    return { items, total, page: input.page, pageSize: input.pageSize };
  }

  async listNotificationPreviews(
    input: ListNotificationPreviewsInput,
    staff: StaffAccess,
  ) {
    if (staff.role !== StaffRole.ADMIN) throw new ForbiddenException();

    const [items, total] = await this.prisma.$transaction(
      [
        this.prisma.notificationPreview.findMany({
          skip: (input.page - 1) * input.pageSize,
          take: input.pageSize,
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          select: {
            id: true,
            eventId: true,
            title: true,
            body: true,
            createdAt: true,
            event: { select: { claimId: true } },
          },
        }),
        this.prisma.notificationPreview.count(),
      ],
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );

    return { items, total, page: input.page, pageSize: input.pageSize };
  }

  async retryEvent(
    eventId: string,
    input: RetryOutboxEventInput,
    staff: StaffAccess,
  ) {
    if (staff.role !== StaffRole.ADMIN) throw new ForbiddenException();

    return await this.prisma.$transaction(
      async (tx) => {
        const foundEvent = await tx.outboxEvent.findUnique({
          where: {
            id: eventId,
          },
          select: {
            id: true,
            status: true,
            attemptCount: true,
            attemptLimit: true,
          },
        });

        if (!foundEvent) {
          throw new NotFoundException();
        }

        if (
          foundEvent.status !== OutboxStatus.FAILED ||
          foundEvent.attemptCount !== input.expectedAttemptCount
        ) {
          throw new ConflictException();
        }

        const grantedAttemptLimit = foundEvent.attemptCount + 1;

        const updated = await tx.outboxEvent.updateMany({
          where: {
            id: eventId,
            status: OutboxStatus.FAILED,
            attemptCount: foundEvent.attemptCount,
            attemptLimit: foundEvent.attemptLimit,
          },
          data: {
            status: OutboxStatus.PENDING,
            attemptLimit: grantedAttemptLimit,
            nextAttemptAt: new Date(),
          },
        });

        if (updated.count !== 1) {
          throw new ConflictException();
        }

        await tx.outboxRetryRequest.create({
          data: {
            eventId,
            requestedById: staff.staffId,
            attemptCount: foundEvent.attemptCount,
            previousAttemptLimit: foundEvent.attemptLimit,
            grantedAttemptLimit,
          },
        });

        return {
          eventId,
          status: OutboxStatus.PENDING,
          attemptCount: foundEvent.attemptCount,
          attemptLimit: grantedAttemptLimit,
        };
      },
      {
        isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
      },
    );
  }
}

import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { ListOutboxEventsInput } from './list-outbox-events.schema.js';
import type { StaffAccess } from '../auth/staff-access.service.js';
import { StaffRole } from '../generated/prisma/enums.js';
import { PrismaService } from '../database/prisma.service.js';
import { Prisma } from '../generated/prisma/client.js';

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
}

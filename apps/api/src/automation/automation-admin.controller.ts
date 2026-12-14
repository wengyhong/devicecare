import {
  Controller,
  Get,
  Query,
  Req,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import { StaffAuthGuard } from '../auth/staff-auth.guard.js';
import type { StaffRequest } from '../auth/staff-request.js';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import { AutomationAdminService } from './automation-admin.service.js';
import { listOutboxEventsSchema } from './list-outbox-events.schema.js';
import type { ListOutboxEventsInput } from './list-outbox-events.schema.js';

@Controller('automation')
@UseGuards(StaffAuthGuard)
export class AutomationAdminController {
  constructor(private readonly adminService: AutomationAdminService) {}

  @Get('events')
  async listEvents(
    @Query(new ZodValidationPipe(listOutboxEventsSchema))
    input: ListOutboxEventsInput,
    @Req() request: StaffRequest,
  ) {
    if (!request.staff) throw new UnauthorizedException();

    const result = await this.adminService.listEvents(input, request.staff);
    return {
      items: result.items.map((event) => ({
        id: event.id,
        claimId: event.claimId,
        eventType: event.eventType,
        status: event.status,
        attemptCount: event.attemptCount,
        lastError: event.lastError,
        createdAt: event.createdAt.toISOString(),
        nextAttemptAt: event.nextAttemptAt.toISOString(),
        deliveredAt: event.deliveredAt?.toISOString() ?? null,
      })),
      total: result.total,
      page: result.page,
      pageSize: result.pageSize,
    };
  }
}

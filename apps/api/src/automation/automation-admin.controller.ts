import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import { StaffAuthGuard } from '../auth/staff-auth.guard.js';
import type { StaffRequest } from '../auth/staff-request.js';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import { AutomationAdminService } from './automation-admin.service.js';
import { listNotificationPreviewsSchema } from './list-notification-previews.schema.js';
import type { ListNotificationPreviewsInput } from './list-notification-previews.schema.js';
import { listOutboxEventsSchema } from './list-outbox-events.schema.js';
import type { ListOutboxEventsInput } from './list-outbox-events.schema.js';
import { retryOutboxEventSchema } from './retry-outbox-event.schema.js';
import type { RetryOutboxEventInput } from './retry-outbox-event.schema.js';

@Controller('automation')
@UseGuards(StaffAuthGuard)
export class AutomationAdminController {
  constructor(private readonly adminService: AutomationAdminService) {}

  @Post('events/:id/retry')
  @HttpCode(200)
  async retryEvent(
    @Param('id', new ParseUUIDPipe()) eventId: string,
    @Body(new ZodValidationPipe(retryOutboxEventSchema))
    input: RetryOutboxEventInput,
    @Req() request: StaffRequest,
  ) {
    if (!request.staff) throw new UnauthorizedException();
    return this.adminService.retryEvent(eventId, input, request.staff);
  }

  @Get('events/:id/attempts')
  async findEventAttempts(
    @Param('id', new ParseUUIDPipe()) eventId: string,
    @Req() request: StaffRequest,
  ) {
    if (!request.staff) throw new UnauthorizedException();

    const result = await this.adminService.findEventAttempts(
      eventId,
      request.staff,
    );
    return {
      eventId: result.eventId,
      total: result.total,
      items: result.items.map((attempt) => ({
        id: attempt.id,
        attemptNumber: attempt.attemptNumber,
        status: attempt.status,
        startedAt: attempt.startedAt.toISOString(),
        finishedAt: attempt.finishedAt?.toISOString() ?? null,
        httpStatus: attempt.httpStatus,
        error: attempt.error,
      })),
    };
  }

  @Get('notification-previews')
  async listNotificationPreviews(
    @Query(new ZodValidationPipe(listNotificationPreviewsSchema))
    input: ListNotificationPreviewsInput,
    @Req() request: StaffRequest,
  ) {
    if (!request.staff) throw new UnauthorizedException();

    const result = await this.adminService.listNotificationPreviews(
      input,
      request.staff,
    );
    return {
      items: result.items.map((preview) => ({
        id: preview.id,
        eventId: preview.eventId,
        claimId: preview.event.claimId,
        title: preview.title,
        body: preview.body,
        createdAt: preview.createdAt.toISOString(),
      })),
      total: result.total,
      page: result.page,
      pageSize: result.pageSize,
    };
  }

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

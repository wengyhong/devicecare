import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Req,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import { StaffAuthGuard } from '../auth/staff-auth.guard.js';
import type { StaffRequest } from '../auth/staff-request.js';
import { ReplyDraftService } from './reply-draft.service.js';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import { updateReplyDraftSchema } from './update-reply-draft.schema.js';
import type { UpdateReplyDraftInput } from './update-reply-draft.schema.js';
import { reviewReplyDraftSchema } from './review-reply-draft.schema.js';
import type { ReviewReplyDraftInput } from './review-reply-draft.schema.js';

@Controller('claims')
@UseGuards(StaffAuthGuard)
export class ReplyDraftController {
  constructor(private readonly replyDraftService: ReplyDraftService) {}

  @Post(':id/reply-drafts/:draftId/review')
  @HttpCode(200)
  async review(
    @Param('id', new ParseUUIDPipe()) claimId: string,
    @Param('draftId', new ParseUUIDPipe()) draftId: string,
    @Body(new ZodValidationPipe(reviewReplyDraftSchema))
    input: ReviewReplyDraftInput,
    @Req() request: StaffRequest,
  ) {
    if (!request.staff) throw new UnauthorizedException();

    return this.replyDraftService.review(
      claimId,
      draftId,
      input,
      request.staff,
    );
  }

  @Patch(':id/reply-drafts/:draftId')
  async update(
    @Param('id', new ParseUUIDPipe()) claimId: string,
    @Param('draftId', new ParseUUIDPipe()) draftId: string,
    @Body(new ZodValidationPipe(updateReplyDraftSchema))
    input: UpdateReplyDraftInput,
    @Req() request: StaffRequest,
  ) {
    if (!request.staff) throw new UnauthorizedException();

    return this.replyDraftService.update(
      claimId,
      draftId,
      input,
      request.staff,
    );
  }

  @Get(':id/reply-drafts')
  async list(
    @Param('id', new ParseUUIDPipe()) claimId: string,
    @Req() request: StaffRequest,
  ) {
    if (!request.staff) throw new UnauthorizedException();

    return this.replyDraftService.list(claimId, request.staff);
  }

  @Post(':id/reply-drafts')
  async create(
    @Param('id', new ParseUUIDPipe()) claimId: string,
    @Req() request: StaffRequest,
  ) {
    if (!request.staff) throw new UnauthorizedException();

    return this.replyDraftService.create(claimId, request.staff);
  }
}

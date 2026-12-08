import {
  BadRequestException,
  Controller,
  Get,
  Header,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
  UnauthorizedException,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { StaffAuthGuard } from '../auth/staff-auth.guard.js';
import { AttachmentService } from './attachment.service.js';
import { MAX_ATTACHMENT_BYTES } from './attachment-policy.js';
import { FileInterceptor } from '@nestjs/platform-express';
import type { StaffRequest } from '../auth/staff-request.js';
import type { Express } from 'express';

@Controller('claims/:claimId/attachments')
@UseGuards(StaffAuthGuard)
export class AttachmentController {
  constructor(private readonly attachmentService: AttachmentService) {}

  @Get()
  async list(
    @Param('claimId', new ParseUUIDPipe()) claimId: string,
    @Req() request: StaffRequest,
  ) {
    if (!request.staff) throw new UnauthorizedException();

    const attachments = await this.attachmentService.listClaimAttachments(
      claimId,
      request.staff,
    );

    return attachments.map((attachment) => ({
      id: attachment.id,
      mimeType: attachment.mimeType,
      sizeBytes: attachment.sizeBytes,
      createdAt: attachment.createdAt.toISOString(),
    }));
  }

  @Post()
  @UseInterceptors(
    FileInterceptor('file', {
      limits: {
        fileSize: MAX_ATTACHMENT_BYTES,
        files: 1,
        fields: 0,
        parts: 1,
      },
    }),
  )
  async upload(
    @Param('claimId', new ParseUUIDPipe()) claimId: string,
    @Req() request: StaffRequest,
    @UploadedFile() file: Express.Multer.File | undefined,
  ) {
    if (!request.staff) throw new UnauthorizedException();

    if (!file) {
      throw new BadRequestException('A photo is required');
    }

    const attachment = await this.attachmentService.upload(
      claimId,
      request.staff,
      file.buffer,
    );

    return {
      id: attachment.id,
      claimId: attachment.claimId,
      mimeType: attachment.mimeType,
      sizeBytes: attachment.sizeBytes,
      createdAt: attachment.createdAt.toISOString(),
    };
  }

  @Get(':attachmentId/access-url')
  @Header('Cache-Control', 'no-store')
  async createPhotoAccessUrl(
    @Param('claimId', new ParseUUIDPipe()) claimId: string,
    @Param('attachmentId', new ParseUUIDPipe()) attachmentId: string,
    @Req() request: StaffRequest,
  ) {
    if (!request.staff) throw new UnauthorizedException();

    return this.attachmentService.createPhotoAccessUrl(
      claimId,
      attachmentId,
      request.staff,
    );
  }
}

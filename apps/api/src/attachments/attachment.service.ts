import {
  ConflictException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../database/prisma.service.js';
import type { StaffAccess } from '../auth/staff-access.service.js';
import { getAttachmentUploadScope } from './attachment-upload-scope.js';
import { AttachmentStatus, ClaimStatus } from '../generated/prisma/enums.js';
import { STORAGE_BUCKET } from './storage-client.provider.js';
import { AttachmentStorageService } from './attachment-storage.service.js';
import { detectAttachmentMimeType } from './detect-attachment-mime-type.js';
import { createAttachmentReference } from './create-attachment-reference.js';
import { Prisma } from '../generated/prisma/client.js';
import {
  ATTACHMENT_CLEANUP_BATCH_SIZE,
  ATTACHMENT_CLEANUP_GRACE_MS,
  ATTACHMENT_URL_TTL_SECONDS,
} from './attachment-policy.js';
import { getClaimReadScope } from '../claims/claim-read-scope.js';

@Injectable()
export class AttachmentService {
  private readonly logger = new Logger(AttachmentService.name);

  constructor(
    private readonly prisma: PrismaService,
    @Inject(STORAGE_BUCKET)
    private readonly bucket: string,
    private readonly storage: AttachmentStorageService,
  ) {}

  async findClaimForUpload(
    claimId: string,
    staff: StaffAccess,
    database: Prisma.TransactionClient = this.prisma,
  ) {
    const scope = getAttachmentUploadScope(staff);

    const result = await database.claim.findFirst({
      where: {
        AND: [{ id: claimId }, scope],
      },

      select: {
        id: true,
        status: true,
      },
    });

    if (result === null) {
      throw new NotFoundException('Claim not found');
    }

    if (result.status === ClaimStatus.RESOLVED) {
      throw new ConflictException(
        'Photos cannot be uploaded to resolved claims',
      );
    }

    return result;
  }

  async createPendingAttachment(
    claimId: string,
    buffer: Uint8Array,
    staff: StaffAccess,
  ) {
    const claim = await this.findClaimForUpload(claimId, staff);

    const mimeType = await detectAttachmentMimeType(buffer);

    const reference = createAttachmentReference(claim.id, mimeType);

    const attachment = await this.prisma.attachment.create({
      data: {
        id: reference.id,
        claimId: claim.id,
        uploadedById: staff.staffId,
        bucket: this.bucket,
        objectPath: reference.objectPath,
        mimeType,
        sizeBytes: buffer.byteLength,
      },
    });

    return { attachment, mimeType };
  }

  async lockClaimForUpload(
    claimId: string,
    staff: StaffAccess,
    tx: Prisma.TransactionClient,
  ) {
    const claim = await this.findClaimForUpload(claimId, staff, tx);

    await tx.$queryRaw`
    SELECT "id"
    FROM "Claim"
    WHERE "id" = ${claim.id}::uuid
    FOR UPDATE`;

    return this.findClaimForUpload(claim.id, staff, tx);
  }

  async finalizeAttachment(
    claimId: string,
    attachmentId: string,
    staff: StaffAccess,
  ) {
    getAttachmentUploadScope(staff);

    const result = await this.prisma.$transaction(async (tx) => {
      const claim = await this.lockClaimForUpload(claimId, staff, tx);

      const attachment = await tx.attachment.findFirst({
        where: {
          id: attachmentId,
          claimId: claim.id,
          uploadedById: staff.staffId,
        },
        select: {
          id: true,
          status: true,
        },
      });

      if (attachment === null) {
        throw new NotFoundException('Attachment not found');
      }

      if (attachment.status !== AttachmentStatus.PENDING) {
        throw new ConflictException('Attachment is no longer pending');
      }

      const result = await tx.attachment.updateMany({
        data: {
          status: AttachmentStatus.AVAILABLE,
          availableAt: new Date(),
        },
        where: {
          id: attachmentId,
          claimId: claim.id,
          uploadedById: staff.staffId,
          status: AttachmentStatus.PENDING,
          availableAt: null,
        },
      });

      if (result.count !== 1) {
        throw new ConflictException('Attachment is no longer pending');
      }

      return tx.attachment.findUniqueOrThrow({
        where: {
          id: attachmentId,
        },
      });
    });

    return result;
  }

  async markAttachForCleanup(attachmentId: string): Promise<boolean> {
    const result = await this.prisma.attachment.updateMany({
      where: {
        id: attachmentId,
        status: AttachmentStatus.PENDING,
        availableAt: null,
      },
      data: {
        status: AttachmentStatus.CLEANUP_PENDING,
      },
    });

    return result.count === 1;
  }

  async upload(claimId: string, staff: StaffAccess, buffer: Uint8Array) {
    const { attachment, mimeType } = await this.createPendingAttachment(
      claimId,
      buffer,
      staff,
    );
    try {
      await this.storage.upload(
        attachment.bucket,
        attachment.objectPath,
        buffer,
        mimeType,
      );

      return await this.finalizeAttachment(
        attachment.claimId,
        attachment.id,
        staff,
      );
    } catch (error) {
      try {
        await this.markAttachForCleanup(attachment.id);
      } catch {
        this.logger.warn('Unable to mark failed photo upload for cleanup');
      }

      throw error;
    }
  }

  async cleanupAttachment(
    attachmentId: string,
    now: Date = new Date(),
  ): Promise<boolean> {
    const cutoff = new Date(now.getTime() - ATTACHMENT_CLEANUP_GRACE_MS);

    const metadata = await this.prisma.attachment.findUnique({
      where: {
        id: attachmentId,
        status: AttachmentStatus.CLEANUP_PENDING,
        availableAt: null,
        updatedAt: { lte: cutoff },
      },
      select: {
        id: true,
        bucket: true,
        objectPath: true,
      },
    });

    if (metadata === null) return false;

    await this.storage.remove(metadata.bucket, metadata.objectPath);

    const result = await this.prisma.attachment.deleteMany({
      where: {
        id: attachmentId,
        bucket: metadata.bucket,
        objectPath: metadata.objectPath,
        status: AttachmentStatus.CLEANUP_PENDING,
        availableAt: null,
        updatedAt: { lte: cutoff },
      },
    });

    return result.count === 1;
  }

  async markStaleAttachmentsForCleanup(
    now: Date = new Date(),
  ): Promise<number> {
    const cutoff = new Date(now.getTime() - ATTACHMENT_CLEANUP_GRACE_MS);

    const result = await this.prisma.attachment.updateMany({
      where: {
        status: AttachmentStatus.PENDING,
        availableAt: null,
        updatedAt: { lte: cutoff },
      },
      data: {
        status: AttachmentStatus.CLEANUP_PENDING,
      },
    });

    return result.count;
  }

  async findAttachmentsForCleanup(now: Date = new Date()) {
    const cutoff = new Date(now.getTime() - ATTACHMENT_CLEANUP_GRACE_MS);

    return this.prisma.attachment.findMany({
      where: {
        status: AttachmentStatus.CLEANUP_PENDING,
        availableAt: null,
        updatedAt: { lte: cutoff },
      },
      orderBy: [{ updatedAt: 'asc' }, { id: 'asc' }],
      take: ATTACHMENT_CLEANUP_BATCH_SIZE,
      select: {
        id: true,
      },
    });
  }

  async runCleanupBatch(now: Date = new Date()): Promise<{
    marked: number;
    cleaned: number;
    skipped: number;
    failed: number;
  }> {
    const marked = await this.markStaleAttachmentsForCleanup(now);

    let cleaned = 0,
      skipped = 0,
      failed = 0;

    const attached = await this.findAttachmentsForCleanup(now);

    for (const attach of attached) {
      try {
        const isCleaned = await this.cleanupAttachment(attach.id, now);

        if (isCleaned) cleaned++;
        else skipped++;
      } catch {
        failed++;
        this.logger.warn(`Unable to clean attachment ${attach.id}`);
      }
    }

    return { marked, cleaned, skipped, failed };
  }

  async createPhotoAccessUrl(
    claimId: string,
    attachmentId: string,
    staff: StaffAccess,
  ) {
    const attachment = await this.findAttachmentForRead(
      claimId,
      attachmentId,
      staff,
    );
    const url = await this.storage.createSignedUrl(
      attachment.bucket,
      attachment.objectPath,
    );

    return { url, expiresInSeconds: ATTACHMENT_URL_TTL_SECONDS };
  }

  async findAttachmentForRead(
    claimId: string,
    attachmentId: string,
    staff: StaffAccess,
  ) {
    const scope = getClaimReadScope(staff);

    const result = await this.prisma.attachment.findFirst({
      where: {
        id: attachmentId,
        claimId,
        status: AttachmentStatus.AVAILABLE,
        claim: scope,
      },
      select: {
        id: true,
        bucket: true,
        objectPath: true,
      },
    });

    if (!result) {
      throw new NotFoundException('Attachment not found');
    }

    return result;
  }

  async listClaimAttachments(claimId: string, staff: StaffAccess) {
    const scope = getClaimReadScope(staff);

    const result = await this.prisma.claim.findFirst({
      where: {
        AND: [{ id: claimId }, scope],
      },
      select: {
        id: true,
      },
    });

    if (!result) {
      throw new NotFoundException('Claim not found');
    }

    return this.prisma.attachment.findMany({
      where: {
        claimId,
        status: AttachmentStatus.AVAILABLE,
        claim: scope,
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      select: {
        id: true,
        mimeType: true,
        sizeBytes: true,
        createdAt: true,
      },
    });
  }
}

import {
  BadGatewayException,
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { StaffAccess } from '../auth/staff-access.service.js';
import { ReplyDraftContextService } from './reply-draft-context.service.js';
import { REPLY_DRAFT_GENERATOR } from './reply-draft-generator.js';
import type { ReplyDraftGenerator } from './reply-draft-generator.js';
import { replyDraftContentSchema } from './reply-draft.schema.js';
import { validateReplyDraftReferences } from './validate-reply-draft-references.js';
import { AI_CONFIGURATION, AiConfiguration } from './ai-configuration.js';
import { PrismaService } from '../database/prisma.service.js';
import { getReplyDraftScope } from './reply-draft-scope.js';
import { REPLY_DRAFT_PROMPT_VERSION } from './reply-draft-prompt.js';
import { REPLY_DRAFT_POLICY } from './reply-draft-policy.js';
import type { UpdateReplyDraftInput } from './update-reply-draft.schema.js';
import type { ReviewReplyDraftInput } from './review-reply-draft.schema.js';
import {
  createHmac,
  randomBytes,
  randomUUID,
  timingSafeEqual,
} from 'node:crypto';
import { replyDraftPreviewSchema } from './reply-draft-preview.schema.js';
import type { SaveReplyDraftInput } from './reply-draft-preview.schema.js';
import type { DeleteReplyDraftInput } from './delete-reply-draft.schema.js';

@Injectable()
export class ReplyDraftService {
  // Unsaved previews belong to this API process and are invalidated on restart.
  private readonly previewSecret = randomBytes(32);
  constructor(
    private readonly contextService: ReplyDraftContextService,
    @Inject(REPLY_DRAFT_GENERATOR)
    private readonly generator: ReplyDraftGenerator,

    @Inject(AI_CONFIGURATION)
    private readonly configuration: AiConfiguration,

    private readonly prisma: PrismaService,
  ) {}

  async prepare(claimId: string, staff: StaffAccess) {
    const context = await this.contextService.findContext(claimId, staff);
    const generated = await this.generator.generate(context);
    const content = replyDraftContentSchema.parse(generated);

    validateReplyDraftReferences(content, context);

    return { context, content };
  }

  async list(claimId: string, staff: StaffAccess) {
    const scope = getReplyDraftScope(staff);

    return this.prisma.$transaction(
      async (tx) => {
        const claim = await tx.claim.findFirst({
          where: { AND: [scope, { id: claimId }] },
          select: { version: true },
        });

        if (!claim) throw new NotFoundException('Claim not found');

        const drafts = await tx.replyDraft.findMany({
          where: { claimId },
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          take: 20,
        });

        return drafts.map((draft) => ({
          ...draft,
          isOutdated: draft.claimVersion !== claim.version,
        }));
      },
      { isolationLevel: 'RepeatableRead' },
    );
  }

  async preview(claimId: string, staff: StaffAccess) {
    const { context, content } = await this.prepare(claimId, staff);
    const preview = {
      ...content,
      id: randomUUID(),
      claimId: context.id,
      claimVersion: context.version,
      generatedById: staff.staffId,
      mode: this.configuration.mode,
      providerModel:
        this.configuration.mode === 'gemini' ? this.configuration.model : null,
      promptVersion: REPLY_DRAFT_PROMPT_VERSION,
      policyVersion: REPLY_DRAFT_POLICY.version,
    };
    const payload = Buffer.from(JSON.stringify(preview)).toString('base64url');
    const signature = createHmac('sha256', this.previewSecret)
      .update(payload)
      .digest('base64url');
    return { ...preview, previewToken: `${payload}.${signature}` };
  }

  private readPreview(token: string) {
    try {
      const parts = token.split('.');
      if (parts.length !== 2) throw new Error('Invalid preview');
      const expected = createHmac('sha256', this.previewSecret)
        .update(parts[0])
        .digest();
      const signature = Buffer.from(parts[1], 'base64url');
      if (
        signature.length !== expected.length ||
        !timingSafeEqual(signature, expected)
      ) {
        throw new Error('Invalid preview');
      }
      return replyDraftPreviewSchema.parse(
        JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8')),
      );
    } catch {
      throw new BadRequestException(
        'Reply preview is invalid or expired. Generate a new draft.',
      );
    }
  }

  async save(claimId: string, input: SaveReplyDraftInput, staff: StaffAccess) {
    const scope = getReplyDraftScope(staff);
    const preview = this.readPreview(input.previewToken);
    if (
      preview.claimId !== claimId ||
      preview.generatedById !== staff.staffId
    ) {
      throw new NotFoundException('Reply preview not found');
    }

    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`
        SELECT "id"
        FROM "Claim"
        WHERE "id" = ${claimId}::uuid
        FOR UPDATE
      `;

      const claim = await tx.claim.findFirst({
        where: {
          AND: [scope, { id: claimId }],
        },
        select: {
          version: true,
        },
      });

      if (!claim) {
        throw new NotFoundException('Claim not found');
      }

      const deletion = await tx.replyDraftDeletion.findFirst({
        where: { id: preview.id, claimId },
      });
      if (deletion)
        throw new ConflictException(
          'This draft was deleted. Generate a new preview.',
        );

      const existing = await tx.replyDraft.findFirst({
        where: { id: preview.id, claimId, generatedById: staff.staffId },
      });
      if (existing) return existing;

      if (claim.version !== preview.claimVersion) {
        throw new ConflictException(
          'Claim changed before saving the reply. Please generate again.',
        );
      }

      return tx.replyDraft.create({
        data: {
          ...preview,
        },
      });
    });
  }

  async delete(
    claimId: string,
    draftId: string,
    input: DeleteReplyDraftInput,
    staff: StaffAccess,
  ) {
    const scope = getReplyDraftScope(staff);
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "Claim" WHERE "id" = ${claimId}::uuid FOR UPDATE`;
      const claim = await tx.claim.findFirst({
        where: { AND: [scope, { id: claimId }] },
        select: { id: true },
      });
      if (!claim) throw new NotFoundException('Claim not found');
      const draft = await tx.replyDraft.findFirst({
        where: { id: draftId, claimId },
      });
      if (!draft) {
        const deletion = await tx.replyDraftDeletion.findFirst({
          where: { id: draftId, claimId },
        });
        if (deletion) return;
        throw new NotFoundException('Reply draft not found');
      }
      const deleted = await tx.replyDraft.deleteMany({
        where: { id: draftId, claimId, version: input.expectedVersion },
      });
      if (deleted.count !== 1)
        throw new ConflictException(
          'Reply draft changed. Refresh drafts before deleting.',
        );
      await tx.replyDraftDeletion.create({
        data: {
          id: draftId,
          claimId,
          draftVersion: draft.version,
          deletedById: staff.staffId,
        },
      });
    });
  }

  async review(
    claimId: string,
    draftId: string,
    input: ReviewReplyDraftInput,
    staff: StaffAccess,
  ) {
    const scope = getReplyDraftScope(staff);

    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`
        SELECT "id"
        FROM "Claim"
        WHERE "id" = ${claimId}::uuid
        FOR UPDATE
      `;

      const claim = await tx.claim.findFirst({
        where: { AND: [scope, { id: claimId }] },
        select: { version: true },
      });
      if (!claim) throw new NotFoundException('Claim not found');

      const draft = await tx.replyDraft.findFirst({
        where: { id: draftId, claimId },
      });
      if (!draft) throw new NotFoundException('Reply draft not found');
      if (draft.claimVersion !== claim.version) {
        throw new ConflictException(
          'Reply draft is outdated. Generate a new draft before reviewing.',
        );
      }

      const updated = await tx.replyDraft.updateMany({
        where: {
          id: draftId,
          claimId,
          version: input.expectedVersion,
          reviewStatus: 'PENDING_REVIEW',
        },
        data: {
          reviewStatus: 'REVIEWED',
          reviewedById: staff.staffId,
          reviewedAt: new Date(),
          version: { increment: 1 },
        },
      });
      if (updated.count !== 1) {
        throw new ConflictException(
          'Reply draft changed or was already reviewed. Refresh drafts.',
        );
      }

      return tx.replyDraft.findUniqueOrThrow({ where: { id: draftId } });
    });
  }

  async update(
    claimId: string,
    draftId: string,
    input: UpdateReplyDraftInput,
    staff: StaffAccess,
  ) {
    const context = await this.contextService.findContext(claimId, staff);

    try {
      validateReplyDraftReferences(input, context);
    } catch (error: unknown) {
      if (error instanceof BadGatewayException) {
        throw new BadRequestException('Reply references an unavailable source');
      }
      throw error;
    }

    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`
        SELECT "id"
        FROM "Claim"
        WHERE "id" = ${context.id}::uuid
        FOR UPDATE
      `;

      const claim = await tx.claim.findFirst({
        where: { AND: [getReplyDraftScope(staff), { id: context.id }] },
        select: { version: true },
      });

      if (!claim) throw new NotFoundException('Claim not found');
      if (claim.version !== context.version) {
        throw new ConflictException(
          'Claim changed. Refresh drafts before editing again.',
        );
      }

      const draft = await tx.replyDraft.findFirst({
        where: { id: draftId, claimId: context.id },
      });

      if (!draft) throw new NotFoundException('Reply draft not found');
      if (draft.claimVersion !== claim.version) {
        throw new ConflictException(
          'Reply draft is outdated. Generate a new draft before editing.',
        );
      }

      const updated = await tx.replyDraft.updateMany({
        where: {
          id: draftId,
          claimId: context.id,
          version: input.expectedVersion,
        },
        data: {
          subject: input.subject,
          body: input.body,
          references: input.references,
          reviewStatus: 'PENDING_REVIEW',
          reviewedById: null,
          reviewedAt: null,
          version: { increment: 1 },
        },
      });

      if (updated.count !== 1) {
        throw new ConflictException(
          'Reply draft changed. Refresh drafts before editing again.',
        );
      }

      return tx.replyDraft.findUniqueOrThrow({ where: { id: draftId } });
    });
  }
}

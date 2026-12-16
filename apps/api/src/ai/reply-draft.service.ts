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

@Injectable()
export class ReplyDraftService {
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

  async create(claimId: string, staff: StaffAccess) {
    const { context, content } = await this.prepare(claimId, staff);

    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`
        SELECT "id"
        FROM "Claim"
        WHERE "id" = ${context.id}::uuid
        FOR UPDATE
      `;

      const claim = await tx.claim.findFirst({
        where: {
          AND: [getReplyDraftScope(staff), { id: context.id }],
        },
        select: {
          version: true,
        },
      });

      if (!claim) {
        throw new NotFoundException('Claim not found');
      }

      if (claim.version !== context.version) {
        throw new ConflictException(
          'Claim changed while generating the reply. Please generate again.',
        );
      }

      return tx.replyDraft.create({
        data: {
          ...content,
          claimId: context.id,
          claimVersion: context.version,
          generatedById: staff.staffId,
          mode: this.configuration.mode,
          providerModel:
            this.configuration.mode === 'gemini'
              ? this.configuration.model
              : null,
          promptVersion: REPLY_DRAFT_PROMPT_VERSION,
          policyVersion: REPLY_DRAFT_POLICY.version,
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

import { z } from 'zod';

export const replyDraftReferenceSchema = z.discriminatedUnion('source', [
  z.strictObject({
    source: z.literal('claim'),
    field: z.enum([
      'type',
      'status',
      'assessment.findings',
      'decision.outcome',
      'decision.rejectionReason',
    ]),
  }),
  z.strictObject({
    source: z.literal('history'),
    historyId: z.uuid(),
  }),
  z.strictObject({
    source: z.literal('policy'),
    sectionId: z.enum([
      'return-eligibility',
      'warranty-eligibility',
      'independent-checks-and-human-decisions',
    ]),
  }),
]);

export const replyDraftContentSchema = z.strictObject({
  subject: z.string().trim().min(1).max(200),
  body: z.string().trim().min(1).max(6000),
  references: z.array(replyDraftReferenceSchema).min(1).max(20),
});

export const replyDraftSchema = replyDraftContentSchema.extend({
  id: z.uuid(),
  claimId: z.uuid(),
  generatedById: z.uuid(),
  reviewedById: z.uuid().nullable(),
  reviewStatus: z.enum(['PENDING_REVIEW', 'REVIEWED']),
  claimVersion: z.number().int().positive(),
  version: z.number().int().positive(),
  mode: z.enum(['mock', 'gemini']),
  providerModel: z.string().min(1).max(100).nullable(),
  promptVersion: z.string().min(1).max(100),
  policyVersion: z.string().min(1).max(100),
  reviewedAt: z.iso.datetime().nullable(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
  isOutdated: z.boolean(),
});

export const replyDraftListSchema = z.array(replyDraftSchema).max(20);

export type ReplyDraft = z.infer<typeof replyDraftSchema>;

export const replyDraftPreviewSchema = z.object({
  ...replyDraftContentSchema.shape,
  id: z.uuid(),
  claimId: z.uuid(),
  generatedById: z.string().min(1),
  claimVersion: z.number().int().positive(),
  mode: z.enum(['mock', 'gemini']),
  providerModel: z.string().min(1).max(100).nullable(),
  promptVersion: z.string().min(1).max(100),
  policyVersion: z.string().min(1).max(100),
  previewToken: z.string().min(1).max(65536),
});
export type ReplyDraftPreview = z.infer<typeof replyDraftPreviewSchema>;

export const updateReplyDraftSchema = replyDraftContentSchema.extend({
  expectedVersion: z.number().int().positive(),
});

export type UpdateReplyDraftInput = z.infer<typeof updateReplyDraftSchema>;

export const reviewReplyDraftSchema = z.strictObject({
  expectedVersion: z.number().int().positive(),
});

export type ReviewReplyDraftInput = z.infer<typeof reviewReplyDraftSchema>;

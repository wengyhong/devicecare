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

export type ReplyDraftContent = z.infer<typeof replyDraftContentSchema>;

export const replyDraftContentJsonSchema = z.toJSONSchema(
  replyDraftContentSchema,
  { target: 'draft-07' },
);

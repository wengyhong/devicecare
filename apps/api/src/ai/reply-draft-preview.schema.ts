import { z } from 'zod';
import { replyDraftContentSchema } from './reply-draft.schema.js';

export const replyDraftPreviewSchema = replyDraftContentSchema.extend({
  id: z.uuid(),
  claimId: z.uuid(),
  claimVersion: z.number().int().positive(),
  generatedById: z.string().min(1),
  mode: z.enum(['mock', 'gemini']),
  providerModel: z.string().min(1).max(100).nullable(),
  promptVersion: z.string().min(1).max(100),
  policyVersion: z.string().min(1).max(100),
});

export const saveReplyDraftSchema = z.strictObject({
  previewToken: z.string().min(1).max(65536),
});

export type SaveReplyDraftInput = z.infer<typeof saveReplyDraftSchema>;

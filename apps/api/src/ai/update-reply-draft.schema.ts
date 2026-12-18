import { z } from 'zod';
import { replyDraftContentSchema } from './reply-draft.schema.js';

export const updateReplyDraftSchema = replyDraftContentSchema.extend({
  expectedVersion: z.number().int().positive(),
});

export type UpdateReplyDraftInput = z.infer<typeof updateReplyDraftSchema>;

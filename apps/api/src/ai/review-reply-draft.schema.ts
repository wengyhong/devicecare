import { z } from 'zod';

export const reviewReplyDraftSchema = z.strictObject({
  expectedVersion: z.number().int().positive(),
});

export type ReviewReplyDraftInput = z.infer<typeof reviewReplyDraftSchema>;

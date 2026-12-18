import { z } from 'zod';

export const deleteReplyDraftSchema = z.strictObject({
  expectedVersion: z.number().int().positive(),
});
export type DeleteReplyDraftInput = z.infer<typeof deleteReplyDraftSchema>;

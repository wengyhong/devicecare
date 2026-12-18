import { z } from 'zod';

export const claimSummarySchema = z.strictObject({
  overview: z.string().trim().min(1).max(600),
  keyEvents: z.array(z.string().trim().min(1).max(240)).max(5),
  outstandingAction: z.string().trim().min(1).max(240).nullable(),
});

export type ClaimSummary = z.infer<typeof claimSummarySchema>;

export const claimSummaryJsonSchema = z.toJSONSchema(claimSummarySchema, {
  target: 'draft-07',
});

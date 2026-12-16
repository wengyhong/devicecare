import { z } from 'zod';

export const claimSummarySchema = z.strictObject({
  overview: z.string().trim().min(1).max(600),
  keyEvents: z.array(z.string().trim().min(1).max(240)).max(5),
  outstandingAction: z.string().trim().min(1).max(240).nullable(),
});

export const claimSummaryResponseSchema = z.object({
  mode: z.literal(['mock', 'gemini']),
  summary: claimSummarySchema,
});

export type ClaimSummaryResponse = z.infer<typeof claimSummaryResponseSchema>;

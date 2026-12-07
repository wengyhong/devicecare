import { z } from 'zod';
import { claimSummarySchema } from './claim-list';

export const claimHistoryEntrySchema = z.object({
  id: z.uuid(),
  claimVersion: z.number().int().positive(),
  action: z.enum([
    'CLAIM_SUBMITTED',
    'ASSESSOR_ASSIGNED',
    'ASSESSMENT_STARTED',
    'ASSESSMENT_COMPLETED',
    'DECISION_RECORDED',
    'ACTION_COMPLETED',
  ]),
  fromStatus: claimSummarySchema.shape.status.nullable(),
  toStatus: claimSummarySchema.shape.status,
  createdAt: z.iso.datetime(),
  actor: z.object({ id: z.uuid(), displayName: z.string().min(1).max(100) }),
  changes: z.json(),
});

export const claimHistorySchema = z.array(claimHistoryEntrySchema);
export type ClaimHistoryEntry = z.infer<typeof claimHistoryEntrySchema>;

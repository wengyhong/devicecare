import { z } from 'zod';

export const createdClaimSchema = z.object({
  id: z.uuid(),
  purchaseRecordId: z.uuid(),
  type: z.enum(['RETURN', 'WARRANTY']),
  status: z.literal('SUBMITTED'),
  description: z.string().min(1).max(2000),
  version: z.literal(1),
  createdAt: z.iso.datetime(),
});

export type CreatedClaim = z.infer<typeof createdClaimSchema>;

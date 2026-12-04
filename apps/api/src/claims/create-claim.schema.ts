import { z } from 'zod';

export const createClaimSchema = z.strictObject({
  purchaseRecordId: z.uuid(),
  type: z.enum(['RETURN', 'WARRANTY']),
  description: z.string().trim().min(1).max(2000),
});

export type CreateClaimInput = z.infer<typeof createClaimSchema>;

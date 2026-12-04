import { z } from 'zod';

export const assignedClaimSchema = z.object({
  id: z.uuid(),
  status: z.literal('SUBMITTED'),
  version: z.number().int().positive().max(2_147_483_647),
  assignedAssessorId: z.uuid(),
});

export type AssignedClaim = z.infer<typeof assignedClaimSchema>;

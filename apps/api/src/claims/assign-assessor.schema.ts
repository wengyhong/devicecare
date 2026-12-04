import { z } from 'zod';

export const assignAssessorSchema = z.strictObject({
  assessorId: z.uuid(),
  expectedVersion: z.number().int().positive().max(2_147_483_647),
});

export type AssignAssessorInput = z.infer<typeof assignAssessorSchema>;

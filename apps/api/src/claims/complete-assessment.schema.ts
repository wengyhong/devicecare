import { z } from 'zod';

export const completeAssessmentSchema = z.strictObject({
  expectedVersion: z.number().int().positive().max(2_147_483_647),
  findings: z.string().trim().min(1).max(4000),
});

export type CompleteAssessmentInput = z.infer<typeof completeAssessmentSchema>;

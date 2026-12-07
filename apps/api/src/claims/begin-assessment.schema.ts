import { z } from 'zod';

export const beginAssessmentSchema = z.strictObject({
  expectedVersion: z.number().int().positive().max(2_147_483_647),
});

export type BeginAssessmentInput = z.infer<typeof beginAssessmentSchema>;

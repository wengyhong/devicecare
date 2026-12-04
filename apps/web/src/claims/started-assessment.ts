import { z } from 'zod';

export const startedAssessmentSchema = z.object({
  id: z.uuid(),
  status: z.literal('ASSESSMENT'),
  version: z.number().int().positive().max(2_147_483_647),
  assignedAssessorId: z.uuid(),
});

export type StartedAssessment = z.infer<typeof startedAssessmentSchema>;

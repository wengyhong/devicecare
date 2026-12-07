import { z } from 'zod';

export const assessmentSchema = z.object({
  id: z.uuid(),
  assessorId: z.uuid(),
  findings: z.string().min(1).max(4000),
  createdAt: z.iso.datetime(),
});

export const completedAssessmentSchema = z.object({
  id: z.uuid(),
  status: z.literal('DECISION_PENDING'),
  version: z.number().int().positive().max(2_147_483_647),
  assignedAssessorId: z.uuid(),
  assessment: assessmentSchema,
});

export type CompletedAssessment = z.infer<typeof completedAssessmentSchema>;

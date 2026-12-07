import { z } from 'zod';

export const assignableAssessorSchema = z.object({
  id: z.uuid(),
  displayName: z.string().min(1).max(100),
});

export const assignableAssessorsSchema = z.array(assignableAssessorSchema);

export type AssignableAssessor = z.infer<typeof assignableAssessorSchema>;

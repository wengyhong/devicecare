import { z } from 'zod';

export const completeActionSchema = z.strictObject({
  expectedVersion: z.number().int().positive().max(2_147_483_647),
  completionDetails: z.string().trim().min(1).max(4000),
});

export type CompleteActionInput = z.infer<typeof completeActionSchema>;

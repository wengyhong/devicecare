import { z } from 'zod';

export const completedActionSchema = z.object({
  id: z.uuid(),
  status: z.literal('RESOLVED'),
  version: z.number().int().positive().max(2_147_483_647),
  resolvedAt: z.iso.datetime(),
});

export type CompletedAction = z.infer<typeof completedActionSchema>;

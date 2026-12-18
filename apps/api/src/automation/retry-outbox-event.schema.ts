import { z } from 'zod';

export const retryOutboxEventSchema = z.strictObject({
  expectedAttemptCount: z.number().int().min(0).max(2_147_483_646),
});

export type RetryOutboxEventInput = z.infer<typeof retryOutboxEventSchema>;

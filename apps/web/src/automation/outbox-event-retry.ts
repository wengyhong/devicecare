import { z } from 'zod';

export const outboxEventRetrySchema = z
  .object({
    eventId: z.uuid(),
    status: z.literal('PENDING'),
    attemptCount: z.number().int().nonnegative(),
    attemptLimit: z.number().int().positive(),
  })
  .refine((value) => value.attemptLimit === value.attemptCount + 1, {
    message: 'A manual retry must authorise exactly one additional attempt',
    path: ['attemptLimit'],
  });

export type OutboxEventRetry = z.infer<typeof outboxEventRetrySchema>;

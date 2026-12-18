import { z } from 'zod';

export const outboxAttemptStatusSchema = z.enum([
  'STARTED',
  'SUCCEEDED',
  'FAILED',
  'LEASE_EXPIRED',
]);

export const outboxDeliveryAttemptSchema = z.object({
  id: z.uuid(),
  attemptNumber: z.number().int().min(1),
  status: outboxAttemptStatusSchema,
  startedAt: z.iso.datetime(),
  finishedAt: z.iso.datetime().nullable(),
  httpStatus: z.number().int().min(100).max(599).nullable(),
  error: z.string().max(1000).nullable(),
});

export const outboxEventAttemptsSchema = z.object({
  eventId: z.uuid(),
  total: z.number().int().nonnegative(),
  items: z.array(outboxDeliveryAttemptSchema).max(20),
});

export type OutboxDeliveryAttempt = z.infer<typeof outboxDeliveryAttemptSchema>;
export type OutboxEventAttempts = z.infer<typeof outboxEventAttemptsSchema>;

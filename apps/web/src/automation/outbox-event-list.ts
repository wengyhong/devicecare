import { z } from 'zod';

export const outboxStatusSchema = z.enum([
  'PENDING',
  'PROCESSING',
  'DELIVERED',
  'FAILED',
]);

export const outboxEventSummarySchema = z.object({
  id: z.uuid(),
  claimId: z.uuid(),
  eventType: z.string().min(1).max(100),
  status: outboxStatusSchema,
  attemptCount: z.number().int().nonnegative(),
  lastError: z.string().max(1000).nullable(),
  createdAt: z.iso.datetime(),
  nextAttemptAt: z.iso.datetime(),
  deliveredAt: z.iso.datetime().nullable(),
});

export const outboxEventListSchema = z.object({
  items: z.array(outboxEventSummarySchema).max(100),
  total: z.number().int().nonnegative(),
  page: z.number().int().min(1).max(10_000),
  pageSize: z.number().int().min(1).max(100),
});

export type OutboxStatus = z.infer<typeof outboxStatusSchema>;
export type OutboxEventSummary = z.infer<typeof outboxEventSummarySchema>;
export type OutboxEventList = z.infer<typeof outboxEventListSchema>;

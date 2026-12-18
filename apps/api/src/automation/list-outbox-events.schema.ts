import { z } from 'zod';
import { OutboxStatus } from '../generated/prisma/enums.js';

export const listOutboxEventsSchema = z.strictObject({
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
  status: z.enum(OutboxStatus).default(OutboxStatus.FAILED),
});

export type ListOutboxEventsInput = z.infer<typeof listOutboxEventsSchema>;

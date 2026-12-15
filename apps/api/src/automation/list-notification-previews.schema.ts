import { z } from 'zod';

export const listNotificationPreviewsSchema = z.strictObject({
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});

export type ListNotificationPreviewsInput = z.infer<
  typeof listNotificationPreviewsSchema
>;

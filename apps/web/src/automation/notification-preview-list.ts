import { z } from 'zod';

export const notificationPreviewListSchema = z.object({
  items: z
    .array(
      z.object({
        id: z.uuid(),
        eventId: z.uuid(),
        claimId: z.uuid(),
        title: z.string().min(1).max(200),
        body: z.string().min(1).max(2000),
        createdAt: z.iso.datetime(),
      }),
    )
    .max(100),
  total: z.number().int().nonnegative(),
  page: z.number().int().min(1).max(10_000),
  pageSize: z.number().int().min(1).max(100),
});

export type NotificationPreviewList = z.infer<
  typeof notificationPreviewListSchema
>;

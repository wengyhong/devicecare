import { z } from 'zod';

export const deliveryConfirmationSchema = z.strictObject({
  eventId: z.uuid(),
  status: z.literal('processed'),
  notificationId: z.uuid(),
});

export type DeliveryConfirmation = z.infer<typeof deliveryConfirmationSchema>;

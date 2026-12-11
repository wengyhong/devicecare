import { z } from 'zod';

export const claimSubmittedEventSchema = z.strictObject({
  eventId: z.uuid(), // UUID: stable across delivery retries
  type: z.literal('claim.submitted'),
  schemaVersion: z.literal(1),
  occurredAt: z.iso.datetime(), // UTC ISO timestamp
  data: z.strictObject({
    claimId: z.uuid(), // UUID
    storeId: z.uuid(),
  }),
});

export type ClaimSubmittedEvent = z.infer<typeof claimSubmittedEventSchema>;

export const claimSubmittedPayloadSchema =
  claimSubmittedEventSchema.shape.data.omit({ claimId: true });

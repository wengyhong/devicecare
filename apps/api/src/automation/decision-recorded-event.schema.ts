import { z } from 'zod';
import { DecisionOutcome } from '../generated/prisma/enums.js';

export const decisionRecordedEventSchema = z.strictObject({
  eventId: z.uuid(),
  type: z.literal('decision.recorded'),
  schemaVersion: z.literal(1),
  occurredAt: z.iso.datetime(),
  data: z.strictObject({
    claimId: z.uuid(),
    storeId: z.uuid(),
    decisionId: z.uuid(),
    outcome: z.enum(DecisionOutcome),
  }),
});

export type DecisionRecordedEvent = z.infer<typeof decisionRecordedEventSchema>;

export const decisionRecordedPayloadSchema =
  decisionRecordedEventSchema.shape.data.omit({ claimId: true });

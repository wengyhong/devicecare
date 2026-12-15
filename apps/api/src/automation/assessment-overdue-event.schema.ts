import { z } from 'zod';

export const assessmentOverdueEventSchema = z.strictObject({
  eventId: z.uuid(),
  type: z.literal('assessment.overdue'),
  schemaVersion: z.literal(1),
  occurredAt: z.iso.datetime(),
  data: z.strictObject({
    claimId: z.uuid(),
    storeId: z.uuid(),
    deadlineAt: z.iso.datetime(),
  }),
});

export type AssessmentOverdueEvent = z.infer<
  typeof assessmentOverdueEventSchema
>;

export const assessmentOverduePayloadSchema =
  assessmentOverdueEventSchema.shape.data.omit({ claimId: true });

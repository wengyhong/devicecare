import { z } from 'zod';

const claimFields = {
  id: z.uuid(),
  version: z.number().int().positive().max(2_147_483_647),
};

const decisionFields = {
  id: z.uuid(),
  decidedById: z.uuid(),
  createdAt: z.iso.datetime(),
};

export const recordedDecisionSchema = z.discriminatedUnion('status', [
  z.object({
    ...claimFields,
    status: z.literal('ACTION_IN_PROGRESS'),
    resolvedAt: z.null(),
    decision: z.object({
      ...decisionFields,
      outcome: z.enum(['REPAIR', 'REPLACEMENT']),
      rejectionReason: z.null(),
    }),
  }),
  z.object({
    ...claimFields,
    status: z.literal('RESOLVED'),
    resolvedAt: z.iso.datetime(),
    decision: z.object({
      ...decisionFields,
      outcome: z.literal('REJECTION'),
      rejectionReason: z
        .string()
        .min(1)
        .max(2000)
        .refine(
          (reason) => reason.trim().length > 0,
          'Rejection reason must not be blank',
        ),
    }),
  }),
]);

export type RecordedDecision = z.infer<typeof recordedDecisionSchema>;

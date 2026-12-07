import { z } from 'zod';
import { assignableAssessorSchema } from './assignable-assessors';

const fields = {
  id: z.uuid(),
  createdAt: z.iso.datetime(),
  decidedBy: assignableAssessorSchema,
};

export const claimDecisionSchema = z.discriminatedUnion('outcome', [
  z.object({
    ...fields,
    outcome: z.enum(['REPAIR', 'REPLACEMENT']),
    rejectionReason: z.null(),
  }),
  z.object({
    ...fields,
    outcome: z.literal('REJECTION'),
    rejectionReason: z
      .string()
      .min(1)
      .max(2000)
      .refine((value) => value.trim().length > 0),
  }),
]);

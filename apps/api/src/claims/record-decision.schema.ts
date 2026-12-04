import { z } from 'zod';
import { DecisionOutcome } from '../generated/prisma/enums.js';

const expectedVersionSchema = z.number().int().positive().max(2_147_483_647);

export const recordDecisionSchema = z.discriminatedUnion('outcome', [
  z.strictObject({
    expectedVersion: expectedVersionSchema,
    outcome: z.literal(DecisionOutcome.REPAIR),
  }),
  z.strictObject({
    expectedVersion: expectedVersionSchema,
    outcome: z.literal(DecisionOutcome.REPLACEMENT),
  }),
  z.strictObject({
    expectedVersion: expectedVersionSchema,
    outcome: z.literal(DecisionOutcome.REJECTION),
    rejectionReason: z.string().trim().min(1).max(2000),
  }),
]);

export type RecordDecisionInput = z.infer<typeof recordDecisionSchema>;

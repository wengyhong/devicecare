import { z } from 'zod';
import { claimSummarySchema } from './claim-list';
import { assignableAssessorSchema } from './assignable-assessors';
import { assessmentSchema } from './completed-assessment';
import { claimDecisionSchema } from './claim-decision';

export const claimDetailsSchema = z.object({
  id: z.uuid(),
  type: claimSummarySchema.shape.type,
  status: claimSummarySchema.shape.status,
  description: z.string().min(1).max(2000),
  version: z.number().int().positive(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
  resolvedAt: z.iso.datetime().nullable(),
  assignedAssessor: assignableAssessorSchema.nullable(),
  decision: claimDecisionSchema.nullable(),
  completion: z
    .object({
      completionDetails: z
        .string()
        .min(1)
        .max(4000)
        .refine((value) => value.trim().length > 0),
      completedAt: z.iso.datetime(),
      completedBy: assignableAssessorSchema,
    })
    .nullable(),
  assessment: assessmentSchema
    .extend({ assessor: assignableAssessorSchema })
    .nullable(),
  purchase: z.object({
    id: z.uuid(),
    purchasedOn: z.iso.date(),
    warrantyMonths: z.number().int().positive().max(2_147_483_647),
    device: z.object({
      serialNumber: z.string().min(1).max(100),
      brand: z.string().min(1).max(100),
      modelName: z.string().min(1).max(100),
    }),
    store: claimSummarySchema.shape.store,
  }),
});

export type ClaimDetails = z.infer<typeof claimDetailsSchema>;

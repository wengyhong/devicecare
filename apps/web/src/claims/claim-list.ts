import { z } from 'zod';

export const claimSummarySchema = z.object({
  id: z.uuid(),
  type: z.enum(['RETURN', 'WARRANTY']),
  status: z.enum([
    'SUBMITTED',
    'ASSESSMENT',
    'DECISION_PENDING',
    'ACTION_IN_PROGRESS',
    'RESOLVED',
  ]),
  createdAt: z.iso.datetime(),
  serialNumber: z.string().min(1).max(100),
  store: z.object({
    code: z.string().min(1).max(20),
    name: z.string().min(1).max(100),
  }),
});

export const claimListSchema = z.object({
  items: z.array(claimSummarySchema).max(100),
  total: z.number().int().nonnegative(),
  page: z.number().int().min(1).max(10_000),
  pageSize: z.number().int().min(1).max(100),
});

export type ClaimSummary = z.infer<typeof claimSummarySchema>;
export type ClaimList = z.infer<typeof claimListSchema>;

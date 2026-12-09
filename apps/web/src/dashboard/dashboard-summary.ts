import { z } from 'zod';
import { claimSummarySchema } from '../claims/claim-list';

export const dashboardQueueItemSchema = z.object({
  id: claimSummarySchema.shape.id,
  type: claimSummarySchema.shape.type,
  status: claimSummarySchema.shape.status,
  createdAt: claimSummarySchema.shape.createdAt,
  serialNumber: claimSummarySchema.shape.serialNumber,
  storeCode: claimSummarySchema.shape.store.shape.code,
  storeName: claimSummarySchema.shape.store.shape.name,
});

export type DashboardQueueItem = z.infer<typeof dashboardQueueItemSchema>;

export const dashboardSummarySchema = z.object({
  generatedAt: z.iso.datetime(),
  assessmentSlaHours: z.number().int().min(1).max(8760),
  openClaims: z.number().int().nonnegative(),
  claimsByStatus: z.record(
    claimSummarySchema.shape.status,
    z.number().int().nonnegative(),
  ),
  claimsByStore: z.array(
    z.object({
      storeId: z.uuid(),
      code: claimSummarySchema.shape.store.shape.code,
      name: claimSummarySchema.shape.store.shape.name,
      count: z.number().int().positive(),
    }),
  ),
  overdueAssessments: z.number().int().nonnegative(),
  averageResolutionHours: z.number().nonnegative().nullable(),
  workQueue: z.object({
    total: z.number().int().nonnegative(),
    items: z.array(dashboardQueueItemSchema).max(10),
  }),
});

export type DashboardSummary = z.infer<typeof dashboardSummarySchema>;

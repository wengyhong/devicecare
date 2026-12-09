import type { ClaimStatus, ClaimType } from '../generated/prisma/enums.js';

export interface DashboardSummary {
  generatedAt: string;
  assessmentSlaHours: number;
  openClaims: number;
  claimsByStatus: Record<ClaimStatus, number>;
  claimsByStore: Array<{
    storeId: string;
    code: string;
    name: string;
    count: number;
  }>;
  overdueAssessments: number;
  averageResolutionHours: number | null;
  workQueue: {
    total: number;
    items: Array<{
      id: string;
      type: ClaimType;
      status: ClaimStatus;
      createdAt: string;
      serialNumber: string;
      storeCode: string;
      storeName: string;
    }>;
  };
}

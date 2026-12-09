import { ClaimStatus, Prisma } from '../generated/prisma/client.js';

export function getOverdueAssessmentFilter(
  referenceTime: Date,
  slaHours: number,
): Prisma.ClaimWhereInput {
  const cutoff = new Date(referenceTime.getTime() - slaHours * 3_600_000);

  return {
    status: {
      in: [ClaimStatus.SUBMITTED, ClaimStatus.ASSESSMENT],
    },
    createdAt: { lt: cutoff },
  };
}

import type { Prisma, StaffRole } from '../../src/generated/prisma/client.js';

export async function createJourneyStaff(
  tx: Prisma.TransactionClient,
  authUserId: string,
  displayName: string,
  role: StaffRole,
  storeIds: string[] = [],
) {
  return await tx.staffProfile.create({
    data: {
      authUserId,
      displayName,
      role,
      isActive: true,
      assignments: {
        create: storeIds.map((storeId) => ({ storeId })),
      },
    },
    include: { assignments: true },
  });
}

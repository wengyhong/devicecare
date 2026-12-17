import { ForbiddenException } from '@nestjs/common';
import { Prisma } from '../generated/prisma/client.js';
import { ClaimStatus, StaffRole } from '../generated/prisma/enums.js';

export function getDashboardQueueFilter(
  role: StaffRole,
): Prisma.ClaimWhereInput {
  switch (role) {
    case StaffRole.ADMIN:
      return {
        OR: [
          { status: ClaimStatus.SUBMITTED, assignedAssessorId: null },
          { status: ClaimStatus.DECISION_PENDING },
        ],
      };

    case StaffRole.WAREHOUSE_STAFF:
      return {
        status: {
          in: [
            ClaimStatus.SUBMITTED,
            ClaimStatus.ASSESSMENT,
            ClaimStatus.ACTION_IN_PROGRESS,
          ],
        },
      };
    case StaffRole.STORE_STAFF:
      // Store staff track submitted claims but have no next workflow action.
      return { id: { in: [] } };

    case StaffRole.SUPPORT_STAFF:
      return {
        status: {
          not: ClaimStatus.RESOLVED,
        },
      };

    default:
      throw new ForbiddenException();
  }
}

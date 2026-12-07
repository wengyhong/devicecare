import { ForbiddenException } from '@nestjs/common';
import type { StaffAccess } from '../auth/staff-access.service.js';
import type { Prisma } from '../generated/prisma/client.js';
import { StaffRole } from '../generated/prisma/enums.js';

export function getClaimReadScope(staff: StaffAccess): Prisma.ClaimWhereInput {
  switch (staff.role) {
    case StaffRole.ADMIN:
      return {};
    case StaffRole.STORE_STAFF:
    case StaffRole.SUPPORT_STAFF:
      return { purchaseRecord: { storeId: { in: staff.storeIds } } };
    case StaffRole.WAREHOUSE_STAFF:
      return { assignedAssessorId: staff.staffId };
    default:
      throw new ForbiddenException();
  }
}

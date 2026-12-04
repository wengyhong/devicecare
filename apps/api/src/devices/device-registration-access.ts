import type { StaffAccess } from '../auth/staff-access.service.js';
import { StaffRole } from '../generated/prisma/enums.js';
import { ForbiddenException } from '@nestjs/common';
export function assertCanRegisterDevice(
  staff: StaffAccess,
  storeId: string,
): void {
  if (
    staff.role === StaffRole.ADMIN ||
    (staff.role === StaffRole.STORE_STAFF && staff.storeIds.includes(storeId))
  ) {
    return;
  } else {
    throw new ForbiddenException(
      'You do not have permission to register devices for this store',
    );
  }
}

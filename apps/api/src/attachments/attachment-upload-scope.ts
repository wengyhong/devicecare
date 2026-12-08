import { ForbiddenException } from '@nestjs/common';
import { StaffAccess } from '../auth/staff-access.service.js';
import { Prisma, StaffRole } from '../generated/prisma/client.js';
import { getClaimReadScope } from '../claims/claim-read-scope.js';

export function getAttachmentUploadScope(
  staff: StaffAccess,
): Prisma.ClaimWhereInput {
  if (
    staff.role !== StaffRole.ADMIN &&
    staff.role !== StaffRole.STORE_STAFF &&
    staff.role !== StaffRole.WAREHOUSE_STAFF
  )
    throw new ForbiddenException();

  return getClaimReadScope(staff);
}

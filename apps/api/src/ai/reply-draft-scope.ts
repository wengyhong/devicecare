import { ForbiddenException } from '@nestjs/common';
import type { StaffAccess } from '../auth/staff-access.service.js';
import { getClaimReadScope } from '../claims/claim-read-scope.js';
import type { Prisma } from '../generated/prisma/client.js';
import { StaffRole } from '../generated/prisma/enums.js';

export function getReplyDraftScope(staff: StaffAccess): Prisma.ClaimWhereInput {
  switch (staff.role) {
    case StaffRole.ADMIN:
      return {};
    case StaffRole.SUPPORT_STAFF:
      return getClaimReadScope(staff);
    default:
      throw new ForbiddenException();
  }
}

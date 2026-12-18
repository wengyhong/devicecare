import { describe, expect, it } from '@jest/globals';
import { ForbiddenException } from '@nestjs/common';
import type { StaffAccess } from '../src/auth/staff-access.service.js';
import { getReplyDraftScope } from '../src/ai/reply-draft-scope.js';
import { StaffRole } from '../src/generated/prisma/enums.js';

describe('Reply-draft claim scope', () => {
  const staff: StaffAccess = {
    staffId: 'fictional-staff',
    role: StaffRole.SUPPORT_STAFF,
    storeIds: ['fictional-store-a', 'fictional-store-b'],
  };

  it('allows Admin to target all claims without store assignments', () => {
    expect(
      getReplyDraftScope({ ...staff, role: StaffRole.ADMIN, storeIds: [] }),
    ).toEqual({});
  });

  it('limits Support staff to their assigned stores', () => {
    expect(getReplyDraftScope(staff)).toEqual({
      purchaseRecord: { storeId: { in: staff.storeIds } },
    });
  });

  it('does not broaden Support access when no stores are assigned', () => {
    expect(getReplyDraftScope({ ...staff, storeIds: [] })).toEqual({
      purchaseRecord: { storeId: { in: [] } },
    });
  });

  it.each([StaffRole.STORE_STAFF, StaffRole.WAREHOUSE_STAFF])(
    'denies %s even with store assignments',
    (role) => {
      expect(() => getReplyDraftScope({ ...staff, role })).toThrow(
        ForbiddenException,
      );
    },
  );

  it('fails closed for an unrecognised runtime role', () => {
    expect(() =>
      getReplyDraftScope({ ...staff, role: 'UNKNOWN' as StaffRole }),
    ).toThrow(ForbiddenException);
  });
});

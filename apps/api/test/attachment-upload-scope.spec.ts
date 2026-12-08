import { describe, expect, it } from '@jest/globals';
import { ForbiddenException } from '@nestjs/common';
import type { StaffAccess } from '../src/auth/staff-access.service.js';
import { StaffRole } from '../src/generated/prisma/enums.js';
import { getAttachmentUploadScope } from '../src/attachments/attachment-upload-scope.js';

describe('Attachment upload scope', () => {
  const staff: StaffAccess = {
    staffId: '11111111-1111-4111-8111-111111111111',
    role: StaffRole.STORE_STAFF,
    storeIds: [
      '22222222-2222-4222-8222-222222222222',
      '33333333-3333-4333-8333-333333333333',
    ],
  };

  it('restricts store staff to all their assigned stores', () => {
    expect(getAttachmentUploadScope(staff)).toEqual({
      purchaseRecord: { storeId: { in: staff.storeIds } },
    });
  });

  it('keeps store staff with no assignments restricted', () => {
    expect(getAttachmentUploadScope({ ...staff, storeIds: [] })).toEqual({
      purchaseRecord: { storeId: { in: [] } },
    });
  });

  it.each([{ storeIds: [] }, { storeIds: staff.storeIds }])(
    'scopes warehouse staff by claim assignment independently of stores %j',
    ({ storeIds }) => {
      expect(
        getAttachmentUploadScope({
          ...staff,
          role: StaffRole.WAREHOUSE_STAFF,
          storeIds,
        }),
      ).toEqual({ assignedAssessorId: staff.staffId });
    },
  );

  it.each([{ storeIds: [] }, { storeIds: staff.storeIds }])(
    'allows admin access independently of stores %j',
    ({ storeIds }) => {
      expect(
        getAttachmentUploadScope({ ...staff, role: StaffRole.ADMIN, storeIds }),
      ).toEqual({});
    },
  );

  it.each([{ storeIds: [] }, { storeIds: staff.storeIds }])(
    'denies support staff upload access even with store assignments %j',
    ({ storeIds }) => {
      expect(() =>
        getAttachmentUploadScope({
          ...staff,
          role: StaffRole.SUPPORT_STAFF,
          storeIds,
        }),
      ).toThrow(ForbiddenException);
    },
  );

  it('denies unrecognised roles instead of returning an unrestricted filter', () => {
    const invalid = { ...staff, role: 'UNKNOWN' } as unknown as StaffAccess;
    expect(() => getAttachmentUploadScope(invalid)).toThrow(ForbiddenException);
  });
});

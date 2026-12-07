import { describe, expect, it } from '@jest/globals';
import { ForbiddenException } from '@nestjs/common';
import type { StaffAccess } from '../src/auth/staff-access.service.js';
import { getClaimReadScope } from '../src/claims/claim-read-scope.js';
import { StaffRole } from '../src/generated/prisma/enums.js';

describe('Claim read scope', () => {
  const staffId = '11111111-1111-4111-8111-111111111111';
  const storeId = '22222222-2222-4222-8222-222222222222';
  const otherStoreId = '33333333-3333-4333-8333-333333333333';

  it.each([{ storeIds: [] }, { storeIds: [storeId] }])(
    'allows Admin across all claims with assignments $storeIds',
    ({ storeIds }) => {
      expect(
        getClaimReadScope({ staffId, role: StaffRole.ADMIN, storeIds }),
      ).toEqual({});
    },
  );

  for (const role of [StaffRole.STORE_STAFF, StaffRole.SUPPORT_STAFF]) {
    it.each([
      { name: 'one store', storeIds: [storeId] },
      { name: 'multiple stores', storeIds: [storeId, otherStoreId] },
      { name: 'no stores', storeIds: [] },
    ])(`scopes ${role} through the purchase for $name`, ({ storeIds }) => {
      expect(getClaimReadScope({ staffId, role, storeIds })).toEqual({
        purchaseRecord: { storeId: { in: storeIds } },
      });
    });
  }

  it.each([{ storeIds: [] }, { storeIds: [storeId, otherStoreId] }])(
    'scopes warehouse staff by assessor identity regardless of stores $storeIds',
    ({ storeIds }) => {
      expect(
        getClaimReadScope({
          staffId,
          role: StaffRole.WAREHOUSE_STAFF,
          storeIds,
        }),
      ).toEqual({
        assignedAssessorId: staffId,
      });
    },
  );

  it.each(['SUPER_ADMIN', '', undefined, null])(
    'fails closed for an unexpected runtime role %j',
    (role) => {
      // Deliberately bypass the compile-time role union to exercise runtime defence.
      const malformed = {
        staffId,
        role,
        storeIds: [storeId],
      } as unknown as StaffAccess;
      expect(() => getClaimReadScope(malformed)).toThrow(ForbiddenException);
    },
  );

  it('uses updated store assignments without retaining the previous scope', () => {
    const staff: StaffAccess = {
      staffId,
      role: StaffRole.STORE_STAFF,
      storeIds: [storeId],
    };
    expect(getClaimReadScope(staff)).toEqual({
      purchaseRecord: { storeId: { in: [storeId] } },
    });
    expect(getClaimReadScope({ ...staff, storeIds: [otherStoreId] })).toEqual({
      purchaseRecord: { storeId: { in: [otherStoreId] } },
    });
    expect(staff.storeIds).toEqual([storeId]);
  });

  it('uses the current warehouse assessor identity for each scope', () => {
    const otherStaffId = '44444444-4444-4444-8444-444444444444';
    expect(
      getClaimReadScope({
        staffId,
        role: StaffRole.WAREHOUSE_STAFF,
        storeIds: [],
      }),
    ).toEqual({ assignedAssessorId: staffId });
    expect(
      getClaimReadScope({
        staffId: otherStaffId,
        role: StaffRole.WAREHOUSE_STAFF,
        storeIds: [],
      }),
    ).toEqual({ assignedAssessorId: otherStaffId });
  });
});

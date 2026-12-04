import 'reflect-metadata';
import { describe, expect, it } from '@jest/globals';
import { ForbiddenException } from '@nestjs/common';
import type { StaffAccess } from '../src/auth/staff-access.service.js';
import { assertCanRegisterDevice } from '../src/devices/device-registration-access.js';
import { StaffRole } from '../src/generated/prisma/enums.js';

describe('Device registration permissions', () => {
  const staffId = '11111111-1111-4111-8111-111111111111';
  const storeA = '22222222-2222-4222-8222-222222222222';
  const storeB = '33333333-3333-4333-8333-333333333333';

  it('allows Admin to register for a store without a store assignment', () => {
    const staff: StaffAccess = {
      staffId,
      role: StaffRole.ADMIN,
      storeIds: [],
    };

    expect(() => assertCanRegisterDevice(staff, storeA)).not.toThrow();
  });

  it('allows store staff to register for an assigned store beyond the first assignment', () => {
    const staff: StaffAccess = {
      staffId,
      role: StaffRole.STORE_STAFF,
      storeIds: [storeA, storeB],
    };

    expect(() => assertCanRegisterDevice(staff, storeB)).not.toThrow();
  });

  it.each([
    {
      name: 'store staff targeting another store',
      role: StaffRole.STORE_STAFF,
      storeIds: [storeA],
      target: storeB,
    },
    {
      name: 'store staff without assignments',
      role: StaffRole.STORE_STAFF,
      storeIds: [],
      target: storeA,
    },
    {
      name: 'warehouse staff assigned to the target store',
      role: StaffRole.WAREHOUSE_STAFF,
      storeIds: [storeA],
      target: storeA,
    },
    {
      name: 'support staff assigned to the target store',
      role: StaffRole.SUPPORT_STAFF,
      storeIds: [storeA],
      target: storeA,
    },
  ])('denies $name', ({ role, storeIds, target }) => {
    const staff: StaffAccess = { staffId, role, storeIds };

    const attempt = () => assertCanRegisterDevice(staff, target);

    expect(attempt).toThrow(ForbiddenException);
    expect(attempt).toThrow(
      'You do not have permission to register devices for this store',
    );
    try {
      attempt();
    } catch (error) {
      expect(error).toMatchObject({ status: 403 });
    }
  });
});

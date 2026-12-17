import { describe, expect, it } from '@jest/globals';
import { ForbiddenException } from '@nestjs/common';
import { getDashboardQueueFilter } from '../src/dashboard/dashboard-queue-filter.js';
import { StaffRole } from '../src/generated/prisma/enums.js';

describe('Dashboard queue role validation', () => {
  it('matches no claims for Store staff because they have no next workflow action', () => {
    expect(getDashboardQueueFilter(StaffRole.STORE_STAFF)).toEqual({
      id: { in: [] },
    });
  });
  it('rejects unknown roles instead of returning an unrestricted filter', () => {
    expect(() => getDashboardQueueFilter('UNKNOWN' as StaffRole)).toThrow(
      ForbiddenException,
    );
  });
});

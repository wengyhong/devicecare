import { describe, expect, it } from '@jest/globals';
import { ForbiddenException } from '@nestjs/common';
import { getDashboardQueueFilter } from '../src/dashboard/dashboard-queue-filter.js';
import type { StaffRole } from '../src/generated/prisma/enums.js';

describe('Dashboard queue role validation', () => {
  it('rejects unknown roles instead of returning an unrestricted filter', () => {
    expect(() => getDashboardQueueFilter('UNKNOWN' as StaffRole)).toThrow(
      ForbiddenException,
    );
  });
});

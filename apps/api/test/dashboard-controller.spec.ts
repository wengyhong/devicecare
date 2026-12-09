import 'reflect-metadata';
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { UnauthorizedException } from '@nestjs/common';
import { DashboardController } from '../src/dashboard/dashboard.controller.js';
import type { DashboardService } from '../src/dashboard/dashboard.service.js';
import type { DashboardSummary } from '../src/dashboard/dashboard-summary.js';
import type { StaffRequest } from '../src/auth/staff-request.js';
import { StaffRole } from '../src/generated/prisma/enums.js';

describe('Dashboard controller', () => {
  const getSummary = jest.fn<DashboardService['getSummary']>();
  const controller = new DashboardController({
    getSummary,
  } as unknown as DashboardService);
  const staff = {
    staffId: 'fictional-staff',
    role: StaffRole.STORE_STAFF,
    storeIds: ['fictional-store'],
  };
  const summary: DashboardSummary = {
    generatedAt: '2026-12-09T12:00:00.000Z',
    assessmentSlaHours: 48,
    openClaims: 0,
    claimsByStatus: {
      SUBMITTED: 0,
      ASSESSMENT: 0,
      DECISION_PENDING: 0,
      ACTION_IN_PROGRESS: 0,
      RESOLVED: 0,
    },
    claimsByStore: [],
    overdueAssessments: 0,
    averageResolutionHours: null,
    workQueue: { total: 0, items: [] },
  };

  beforeEach(() => {
    getSummary.mockReset().mockResolvedValue(summary);
  });

  it('rejects missing staff access before calling the service', () => {
    expect(() => controller.getSummary({} as StaffRequest)).toThrow(
      UnauthorizedException,
    );
    expect(getSummary).not.toHaveBeenCalled();
  });

  it('passes only server-resolved staff access and returns the service response', async () => {
    const request = {
      staff,
      query: { role: 'ADMIN', storeIds: ['another-store'] },
      body: { staffId: 'another-staff' },
    } as unknown as StaffRequest;
    await expect(controller.getSummary(request)).resolves.toBe(summary);
    expect(getSummary).toHaveBeenCalledTimes(1);
    expect(getSummary).toHaveBeenCalledWith(staff);
  });

  it('propagates service failure instead of returning a successful empty dashboard', async () => {
    const failure = new Error('Fictional dashboard failure');
    getSummary.mockRejectedValue(failure);
    await expect(controller.getSummary({ staff } as StaffRequest)).rejects.toBe(
      failure,
    );
  });
});

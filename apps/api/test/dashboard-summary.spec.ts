import 'reflect-metadata';
import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { DashboardService } from '../src/dashboard/dashboard.service.js';
import type { PrismaService } from '../src/database/prisma.service.js';
import type { Prisma } from '../src/generated/prisma/client.js';
import {
  ClaimStatus,
  ClaimType,
  StaffRole,
} from '../src/generated/prisma/enums.js';

describe('Dashboard summary assembly', () => {
  const service = new DashboardService({} as PrismaService, 24);
  const staff = {
    staffId: 'fictional-staff',
    role: StaffRole.STORE_STAFF,
    storeIds: ['fictional-store'],
  };
  const tx = {} as Prisma.TransactionClient;
  const referenceTime = new Date('2026-12-09T20:00:00+08:00');

  function mockMetrics() {
    return {
      countOpenClaims: jest
        .spyOn(service, 'countOpenClaims')
        .mockResolvedValue(0),
      countClaimsByStatus: jest
        .spyOn(service, 'countClaimsByStatus')
        .mockResolvedValue({
          SUBMITTED: 0,
          ASSESSMENT: 0,
          DECISION_PENDING: 0,
          ACTION_IN_PROGRESS: 0,
          RESOLVED: 0,
        }),
      countClaimsByStore: jest
        .spyOn(service, 'countClaimsByStore')
        .mockResolvedValue([]),
      countOverdueAssessments: jest
        .spyOn(service, 'countOverdueAssessments')
        .mockResolvedValue(0),
      averageResolutionHours: jest
        .spyOn(service, 'averageResolutionHours')
        .mockResolvedValue(null),
      countWorkQueue: jest
        .spyOn(service, 'countWorkQueue')
        .mockResolvedValue(0),
      findWorkQueue: jest.spyOn(service, 'findWorkQueue').mockResolvedValue([]),
    };
  }

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('builds a complete empty summary with the configured SLA', async () => {
    const queries = mockMetrics();
    await expect(
      service.readSummary(staff, referenceTime, tx),
    ).resolves.toEqual({
      generatedAt: '2026-12-09T12:00:00.000Z',
      assessmentSlaHours: 24,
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
    });
    for (const [name, query] of Object.entries(queries)) {
      expect(query).toHaveBeenCalledTimes(1);
      if (name === 'countOverdueAssessments') {
        expect(query).toHaveBeenCalledWith(staff, referenceTime, tx);
      } else {
        expect(query).toHaveBeenCalledWith(staff, tx);
      }
    }
  });

  it('flattens queue fields, serializes dates, and preserves the independent total and zero average', async () => {
    const queries = mockMetrics();
    queries.countOpenClaims.mockResolvedValue(15);
    queries.countClaimsByStatus.mockResolvedValue({
      SUBMITTED: 15,
      ASSESSMENT: 0,
      DECISION_PENDING: 0,
      ACTION_IN_PROGRESS: 0,
      RESOLVED: 1,
    });
    queries.countClaimsByStore.mockResolvedValue([
      {
        storeId: 'fictional-store',
        code: '001',
        name: 'Fictional Store',
        count: 16,
      },
    ]);
    queries.countOverdueAssessments.mockResolvedValue(3);
    queries.averageResolutionHours.mockResolvedValue(0);
    queries.countWorkQueue.mockResolvedValue(15);
    queries.findWorkQueue.mockResolvedValue([
      {
        id: 'fictional-claim',
        type: ClaimType.WARRANTY,
        status: ClaimStatus.SUBMITTED,
        createdAt: new Date('2026-12-08T08:00:00+08:00'),
        purchaseRecord: {
          device: { serialNumber: 'FICTIONAL-001' },
          store: { code: '001', name: 'Fictional Store' },
        },
      },
    ]);
    const result = await service.readSummary(staff, referenceTime, tx);
    expect(result).toMatchObject({
      openClaims: 15,
      claimsByStatus: { SUBMITTED: 15, RESOLVED: 1 },
      claimsByStore: [{ count: 16 }],
      overdueAssessments: 3,
      averageResolutionHours: 0,
    });
    expect(result.workQueue).toEqual({
      total: 15,
      items: [
        {
          id: 'fictional-claim',
          type: 'WARRANTY',
          status: 'SUBMITTED',
          createdAt: '2026-12-08T00:00:00.000Z',
          serialNumber: 'FICTIONAL-001',
          storeCode: '001',
          storeName: 'Fictional Store',
        },
      ],
    });
  });

  it.each([
    'countOpenClaims',
    'countClaimsByStatus',
    'countClaimsByStore',
    'countOverdueAssessments',
    'averageResolutionHours',
    'countWorkQueue',
    'findWorkQueue',
  ] as const)(
    'propagates %s failure instead of returning a partial summary',
    async (name) => {
      const queries = mockMetrics();
      const failure = new Error(`Fictional ${name} failure`);
      queries[name].mockRejectedValue(failure);
      await expect(service.readSummary(staff, referenceTime, tx)).rejects.toBe(
        failure,
      );
    },
  );
});

import { randomUUID } from 'node:crypto';
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  jest,
} from '@jest/globals';
import { PrismaService } from '../src/database/prisma.service.js';
import { getOverdueAssessmentFilter } from '../src/dashboard/overdue-assessment-filter.js';
import { getDashboardQueueFilter } from '../src/dashboard/dashboard-queue-filter.js';
import { DashboardService } from '../src/dashboard/dashboard.service.js';
import { getClaimReadScope } from '../src/claims/claim-read-scope.js';
import {
  ClaimStatus,
  ClaimType,
  StaffRole,
} from '../src/generated/prisma/enums.js';
import { loadTestDatabaseUrl } from './helpers/test-database.js';

describe('Dashboard filters with PostgreSQL', () => {
  let prisma: PrismaService;
  let storeIds: string[];
  let deviceIds: string[];
  let purchaseIds: string[];
  let staffIds: string[];
  const now = new Date('2026-12-09T12:00:00Z');
  const cutoff = new Date('2026-12-07T12:00:00Z');

  beforeAll(async () => {
    prisma = new PrismaService(loadTestDatabaseUrl());
    await prisma.$connect();
  });
  beforeEach(async () => {
    storeIds = [randomUUID(), randomUUID()];
    deviceIds = [randomUUID(), randomUUID()];
    purchaseIds = [randomUUID(), randomUUID()];
    staffIds = [randomUUID(), randomUUID(), randomUUID()];
    await prisma.store.createMany({
      data: storeIds.map((id) => ({
        id,
        code: `D-${randomUUID().slice(0, 8)}`,
        name: 'Fictional Dashboard Store',
      })),
    });
    await prisma.staffProfile.createMany({
      data: staffIds.map((id, index) => ({
        id,
        authUserId: randomUUID(),
        displayName: 'Fictional Dashboard Staff',
        role: index === 0 ? StaffRole.STORE_STAFF : StaffRole.WAREHOUSE_STAFF,
        isActive: true,
      })),
    });
    await prisma.device.createMany({
      data: deviceIds.map((id) => ({
        id,
        serialNumber: `DASH-${id}`,
        brand: 'Fictional Devices',
        modelName: 'Dashboard Demo',
      })),
    });
    await prisma.purchaseRecord.createMany({
      data: purchaseIds.map((id, index) => ({
        id,
        deviceId: deviceIds[index],
        storeId: storeIds[index],
        purchasedOn: new Date('2026-01-01T00:00:00Z'),
        warrantyMonths: 12,
      })),
    });
  });
  afterEach(async () => {
    await prisma.claim.deleteMany({
      where: { purchaseRecordId: { in: purchaseIds } },
    });
    await prisma.purchaseRecord.deleteMany({
      where: { id: { in: purchaseIds } },
    });
    await prisma.device.deleteMany({ where: { id: { in: deviceIds } } });
    await prisma.staffProfile.deleteMany({ where: { id: { in: staffIds } } });
    await prisma.store.deleteMany({ where: { id: { in: storeIds } } });
  });
  afterAll(async () => {
    await prisma?.$disconnect();
  });

  function createClaim(
    status: ClaimStatus,
    createdAt: Date,
    purchaseIndex = 0,
    assignedAssessorId: string | null = null,
  ) {
    return prisma.claim.create({
      data: {
        purchaseRecordId: purchaseIds[purchaseIndex],
        submittedById: staffIds[0],
        type: ClaimType.WARRANTY,
        description: 'Fictional SLA boundary test.',
        status,
        createdAt,
        assignedAssessorId,
        resolvedAt: status === ClaimStatus.RESOLVED ? now : null,
      },
    });
  }

  function matching(filter = getOverdueAssessmentFilter(now, 48)) {
    return prisma.claim.findMany({
      where: { AND: [{ purchaseRecordId: { in: purchaseIds } }, filter] },
      select: { id: true },
    });
  }

  describe('Dashboard summary transactions', () => {
    it('keeps one snapshot when another transaction submits a claim between metric queries', async () => {
      const service = new DashboardService(prisma, 48);
      const staff = {
        staffId: staffIds[0],
        role: StaffRole.STORE_STAFF,
        storeIds: [storeIds[0]],
      };
      const originalCount = service.countOpenClaims.bind(service);
      const count = jest
        .spyOn(service, 'countOpenClaims')
        .mockImplementationOnce(async (access, database) => {
          // The first read establishes the snapshot; this separate client then commits a new claim.
          const total = await originalCount(access, database);
          await createClaim(
            ClaimStatus.SUBMITTED,
            new Date('2026-01-02T00:00:00Z'),
          );
          return total;
        });
      try {
        const first = await service.getSummary(staff);
        expect(first.openClaims).toBe(0);
        expect(first.claimsByStatus.SUBMITTED).toBe(0);
        expect(first.claimsByStore).toEqual([]);
        expect(first.overdueAssessments).toBe(0);
        expect(first.workQueue).toEqual({ total: 0, items: [] });
        const next = await service.getSummary(staff);
        expect(next.openClaims).toBe(1);
        expect(next.claimsByStatus.SUBMITTED).toBe(1);
        expect(next.claimsByStore).toHaveLength(1);
        expect(next.workQueue.total).toBe(1);
        expect(next.workQueue.items).toHaveLength(1);
      } finally {
        count.mockRestore();
      }
    });

    it('rejects an unknown role instead of returning unrestricted metrics', async () => {
      await expect(
        new DashboardService(prisma, 48).getSummary({
          staffId: staffIds[0],
          role: 'UNKNOWN' as StaffRole,
          storeIds: [],
        }),
      ).rejects.toMatchObject({ status: 403 });
    });

    it('propagates summary failure and allows a subsequent transaction to succeed', async () => {
      const service = new DashboardService(prisma, 48);
      const staff = {
        staffId: staffIds[0],
        role: StaffRole.STORE_STAFF,
        storeIds: [storeIds[0]],
      };
      const failure = new Error('Fictional summary query failure');
      const queue = jest
        .spyOn(service, 'findWorkQueue')
        .mockRejectedValueOnce(failure);
      try {
        await expect(service.getSummary(staff)).rejects.toBe(failure);
        await expect(service.getSummary(staff)).resolves.toMatchObject({
          openClaims: 0,
          workQueue: { total: 0, items: [] },
        });
      } finally {
        queue.mockRestore();
      }
    });
  });

  describe('Dashboard summary composition', () => {
    it('combines scoped metrics and a bounded preview into one serializable response', async () => {
      for (let index = 0; index < 12; index++) {
        await createClaim(
          ClaimStatus.SUBMITTED,
          new Date(cutoff.getTime() - 1),
        );
      }
      await createClaim(
        ClaimStatus.RESOLVED,
        new Date(now.getTime() - 2 * 3_600_000),
      );
      await createClaim(ClaimStatus.SUBMITTED, cutoff, 1);
      const result = await new DashboardService(prisma, 48).readSummary(
        {
          staffId: staffIds[0],
          role: StaffRole.STORE_STAFF,
          storeIds: [storeIds[0]],
        },
        now,
        prisma,
      );
      expect(result).toMatchObject({
        generatedAt: now.toISOString(),
        assessmentSlaHours: 48,
        openClaims: 12,
        claimsByStatus: {
          SUBMITTED: 12,
          ASSESSMENT: 0,
          DECISION_PENDING: 0,
          ACTION_IN_PROGRESS: 0,
          RESOLVED: 1,
        },
        claimsByStore: [{ storeId: storeIds[0], count: 13 }],
        overdueAssessments: 12,
        averageResolutionHours: 2,
        workQueue: { total: 12 },
      });
      expect(result.claimsByStore).toHaveLength(1);
      expect(result.workQueue.items).toHaveLength(10);
      expect(
        result.workQueue.items.every(
          (item) => item.serialNumber === `DASH-${deviceIds[0]}`,
        ),
      ).toBe(true);
      expect(JSON.parse(JSON.stringify(result))).toEqual(result);
    });

    it('returns an empty summary for a user with no store assignments', async () => {
      await createClaim(ClaimStatus.RESOLVED, cutoff);
      const result = await new DashboardService(prisma, 48).readSummary(
        {
          staffId: staffIds[0],
          role: StaffRole.SUPPORT_STAFF,
          storeIds: [],
        },
        now,
        prisma,
      );
      expect(result).toEqual({
        generatedAt: now.toISOString(),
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
      });
    });
  });

  describe('Scoped resolved-claim timestamps', () => {
    it.each([
      { role: StaffRole.ADMIN, hours: [1, 2, 3] },
      { role: StaffRole.STORE_STAFF, hours: [1, 2] },
      { role: StaffRole.SUPPORT_STAFF, hours: [1, 2] },
      { role: StaffRole.WAREHOUSE_STAFF, hours: [1] },
    ])(
      'returns only resolved timestamps within $role scope',
      async ({ role, hours }) => {
        await createClaim(
          ClaimStatus.RESOLVED,
          new Date(now.getTime() - 3_600_000),
          0,
          staffIds[1],
        );
        await createClaim(
          ClaimStatus.RESOLVED,
          new Date(now.getTime() - 2 * 3_600_000),
        );
        await createClaim(
          ClaimStatus.RESOLVED,
          new Date(now.getTime() - 3 * 3_600_000),
          1,
          staffIds[2],
        );
        for (const status of Object.values(ClaimStatus).filter(
          (status) => status !== ClaimStatus.RESOLVED,
        )) {
          await createClaim(status, cutoff, 0, staffIds[1]);
        }
        const result = await new DashboardService(
          prisma,
          48,
        ).findResolvedClaimTimes({
          staffId:
            role === StaffRole.WAREHOUSE_STAFF ? staffIds[1] : staffIds[0],
          role,
          storeIds: [storeIds[0]],
        });
        expect(
          result
            .map(
              (row) =>
                (row.resolvedAt!.getTime() - row.createdAt.getTime()) /
                3_600_000,
            )
            .sort(),
        ).toEqual(hours);
        await expect(
          new DashboardService(prisma, 48).averageResolutionHours({
            staffId:
              role === StaffRole.WAREHOUSE_STAFF ? staffIds[1] : staffIds[0],
            role,
            storeIds: [storeIds[0]],
          }),
        ).resolves.toBe(
          hours.reduce((total, value) => total + value, 0) / hours.length,
        );
        for (const row of result) {
          expect(Object.keys(row).sort()).toEqual(['createdAt', 'resolvedAt']);
          expect(row.resolvedAt).toEqual(now);
        }
      },
    );

    it.each([StaffRole.STORE_STAFF, StaffRole.SUPPORT_STAFF])(
      'returns no timestamps for %s without assignments',
      async (role) => {
        await createClaim(ClaimStatus.RESOLVED, cutoff);
        await expect(
          new DashboardService(prisma, 48).findResolvedClaimTimes({
            staffId: staffIds[0],
            role,
            storeIds: [],
          }),
        ).resolves.toEqual([]);
        await expect(
          new DashboardService(prisma, 48).averageResolutionHours({
            staffId: staffIds[0],
            role,
            storeIds: [],
          }),
        ).resolves.toBeNull();
      },
    );

    it('returns no timestamps when the permitted store has no resolved claims', async () => {
      await createClaim(ClaimStatus.ASSESSMENT, cutoff);
      await expect(
        new DashboardService(prisma, 48).findResolvedClaimTimes({
          staffId: staffIds[0],
          role: StaffRole.STORE_STAFF,
          storeIds: [storeIds[0]],
        }),
      ).resolves.toEqual([]);
    });

    it('reads an uncommitted resolution only through the supplied transaction', async () => {
      const claim = await createClaim(ClaimStatus.SUBMITTED, cutoff);
      const service = new DashboardService(prisma, 48);
      const staff = {
        staffId: staffIds[0],
        role: StaffRole.STORE_STAFF,
        storeIds: [storeIds[0]],
      };
      const rollback = new Error('Fictional resolution timestamp rollback');
      await expect(
        prisma.$transaction(async (tx) => {
          await tx.claim.update({
            where: { id: claim.id },
            data: { status: ClaimStatus.RESOLVED, resolvedAt: now },
          });
          await expect(
            service.findResolvedClaimTimes(staff, tx),
          ).resolves.toEqual([{ createdAt: cutoff, resolvedAt: now }]);
          await expect(service.averageResolutionHours(staff, tx)).resolves.toBe(
            48,
          );
          await expect(
            service.averageResolutionHours(staff),
          ).resolves.toBeNull();
          await expect(service.findResolvedClaimTimes(staff)).resolves.toEqual(
            [],
          );
          throw rollback;
        }),
      ).rejects.toBe(rollback);
    });
  });

  describe('Purchase-to-store lookup', () => {
    it('returns only requested purchases and the selected store metadata', async () => {
      const store = await prisma.store.findUniqueOrThrow({
        where: { id: storeIds[0] },
      });
      await expect(
        new DashboardService(prisma, 48).findPurchaseStores([purchaseIds[0]]),
      ).resolves.toEqual([
        {
          id: purchaseIds[0],
          store: { id: store.id, code: store.code, name: store.name },
        },
      ]);
    });

    it('returns no purchases for an empty ID list', async () => {
      await expect(
        new DashboardService(prisma, 48).findPurchaseStores([]),
      ).resolves.toEqual([]);
    });

    it('reads uncommitted store metadata only through the supplied transaction', async () => {
      const service = new DashboardService(prisma, 48);
      const rollback = new Error('Fictional store lookup rollback');
      const name = 'Fictional Uncommitted Store Name';
      await expect(
        prisma.$transaction(async (tx) => {
          await tx.store.update({ where: { id: storeIds[0] }, data: { name } });
          const inside = await service.findPurchaseStores([purchaseIds[0]], tx);
          const outside = await service.findPurchaseStores([purchaseIds[0]]);
          expect(inside[0].store.name).toBe(name);
          expect(outside[0].store.name).toBe('Fictional Dashboard Store');
          throw rollback;
        }),
      ).rejects.toBe(rollback);
    });
  });

  describe('Scoped claim counts by purchase', () => {
    it.each([
      { role: StaffRole.ADMIN, expected: [6, 5] },
      { role: StaffRole.STORE_STAFF, expected: [6, 0] },
      { role: StaffRole.SUPPORT_STAFF, expected: [6, 0] },
      { role: StaffRole.WAREHOUSE_STAFF, expected: [5, 0] },
    ])('groups all statuses within $role scope', async ({ role, expected }) => {
      for (const status of Object.values(ClaimStatus)) {
        await createClaim(status, cutoff, 0, staffIds[1]);
        await createClaim(status, cutoff, 1, staffIds[2]);
      }
      await createClaim(ClaimStatus.SUBMITTED, cutoff);
      const result = await new DashboardService(
        prisma,
        48,
      ).countClaimsByPurchase({
        staffId: role === StaffRole.WAREHOUSE_STAFF ? staffIds[1] : staffIds[0],
        role,
        storeIds: [storeIds[0]],
      });
      const counts = new Map(
        result.map((group) => [group.purchaseRecordId, group._count._all]),
      );
      for (const [index, purchaseId] of purchaseIds.entries()) {
        expect(counts.get(purchaseId) ?? 0).toBe(expected[index]);
      }
      expect(result).toHaveLength(expected.filter((count) => count > 0).length);
    });

    it.each([StaffRole.STORE_STAFF, StaffRole.SUPPORT_STAFF])(
      'returns no groups for %s without store assignments',
      async (role) => {
        await createClaim(ClaimStatus.SUBMITTED, cutoff);
        await expect(
          new DashboardService(prisma, 48).countClaimsByPurchase({
            staffId: staffIds[0],
            role,
            storeIds: [],
          }),
        ).resolves.toEqual([]);
      },
    );

    it('omits purchases with no claims', async () => {
      await expect(
        new DashboardService(prisma, 48).countClaimsByPurchase({
          staffId: staffIds[0],
          role: StaffRole.STORE_STAFF,
          storeIds: [storeIds[0]],
        }),
      ).resolves.toEqual([]);
    });

    it('reads uncommitted groups only through the supplied transaction', async () => {
      const service = new DashboardService(prisma, 48);
      const staff = {
        staffId: staffIds[0],
        role: StaffRole.STORE_STAFF,
        storeIds: [storeIds[0]],
      };
      const rollback = new Error('Fictional purchase grouping rollback');
      await expect(
        prisma.$transaction(async (tx) => {
          await tx.claim.create({
            data: {
              purchaseRecordId: purchaseIds[0],
              submittedById: staffIds[0],
              type: ClaimType.WARRANTY,
              description: 'Fictional purchase grouping transaction.',
            },
          });
          await expect(
            service.countClaimsByPurchase(staff, tx),
          ).resolves.toEqual([
            { purchaseRecordId: purchaseIds[0], _count: { _all: 1 } },
          ]);
          await expect(service.countClaimsByPurchase(staff)).resolves.toEqual(
            [],
          );
          throw rollback;
        }),
      ).rejects.toBe(rollback);
    });
  });

  describe('Scoped claim counts by store', () => {
    it.each([
      { role: StaffRole.ADMIN, expected: [2, 1] },
      { role: StaffRole.STORE_STAFF, expected: [2, 0] },
      { role: StaffRole.SUPPORT_STAFF, expected: [2, 0] },
      { role: StaffRole.WAREHOUSE_STAFF, expected: [1, 0] },
    ])(
      'includes only claims permitted to $role',
      async ({ role, expected }) => {
        await createClaim(ClaimStatus.RESOLVED, cutoff, 0, staffIds[1]);
        await createClaim(ClaimStatus.SUBMITTED, cutoff);
        await createClaim(ClaimStatus.SUBMITTED, cutoff, 1, staffIds[2]);
        const result = await new DashboardService(
          prisma,
          48,
        ).countClaimsByStore({
          staffId:
            role === StaffRole.WAREHOUSE_STAFF ? staffIds[1] : staffIds[0],
          role,
          storeIds: [storeIds[0]],
        });
        expect(result).toHaveLength(
          expected.filter((count) => count > 0).length,
        );
        for (const [index, storeId] of storeIds.entries()) {
          expect(
            result.find((store) => store.storeId === storeId)?.count ?? 0,
          ).toBe(expected[index]);
        }
        expect(result.map((store) => store.code)).toEqual(
          result.map((store) => store.code).sort(),
        );
      },
    );

    it('combines separate purchases at the same store into one total', async () => {
      await prisma.purchaseRecord.update({
        where: { id: purchaseIds[1] },
        data: { storeId: storeIds[0] },
      });
      await createClaim(ClaimStatus.SUBMITTED, cutoff);
      await createClaim(ClaimStatus.RESOLVED, cutoff);
      await createClaim(ClaimStatus.ASSESSMENT, cutoff, 1);
      const store = await prisma.store.findUniqueOrThrow({
        where: { id: storeIds[0] },
      });
      await expect(
        new DashboardService(prisma, 48).countClaimsByStore({
          staffId: staffIds[0],
          role: StaffRole.ADMIN,
          storeIds: [],
        }),
      ).resolves.toEqual([
        { storeId: store.id, code: store.code, name: store.name, count: 3 },
      ]);
    });

    it.each([StaffRole.STORE_STAFF, StaffRole.SUPPORT_STAFF])(
      'returns no store groups for %s without assignments',
      async (role) => {
        await createClaim(ClaimStatus.SUBMITTED, cutoff);
        await expect(
          new DashboardService(prisma, 48).countClaimsByStore({
            staffId: staffIds[0],
            role,
            storeIds: [],
          }),
        ).resolves.toEqual([]);
      },
    );

    it('uses the supplied transaction for both counts and store metadata', async () => {
      const service = new DashboardService(prisma, 48);
      const staff = {
        staffId: staffIds[0],
        role: StaffRole.STORE_STAFF,
        storeIds: [storeIds[0]],
      };
      const rollback = new Error('Fictional store-count rollback');
      await expect(
        prisma.$transaction(async (tx) => {
          await tx.store.update({
            where: { id: storeIds[0] },
            data: { name: 'Fictional Transaction Store' },
          });
          await tx.claim.create({
            data: {
              purchaseRecordId: purchaseIds[0],
              submittedById: staffIds[0],
              type: ClaimType.WARRANTY,
              description: 'Fictional store-count transaction.',
            },
          });
          const result = await service.countClaimsByStore(staff, tx);
          expect(result).toHaveLength(1);
          expect(result[0]).toMatchObject({
            storeId: storeIds[0],
            name: 'Fictional Transaction Store',
            count: 1,
          });
          await expect(service.countClaimsByStore(staff)).resolves.toEqual([]);
          throw rollback;
        }),
      ).rejects.toBe(rollback);
    });
  });

  describe('Scoped overdue-assessment counts', () => {
    it.each([
      { role: StaffRole.ADMIN, expected: 5 },
      { role: StaffRole.STORE_STAFF, expected: 3 },
      { role: StaffRole.SUPPORT_STAFF, expected: 3 },
      { role: StaffRole.WAREHOUSE_STAFF, expected: 2 },
    ])(
      'counts only overdue assessment work within $role scope',
      async ({ role, expected }) => {
        const service = new DashboardService(prisma, 48);
        const staff = {
          staffId:
            role === StaffRole.WAREHOUSE_STAFF ? staffIds[1] : staffIds[0],
          role,
          storeIds: [storeIds[0]],
        };
        const baseline = await service.countOverdueAssessments(staff, now);
        for (const status of Object.values(ClaimStatus)) {
          await createClaim(
            status,
            new Date('2026-12-01T00:00:00Z'),
            0,
            staffIds[1],
          );
          await createClaim(
            status,
            new Date('2026-12-01T00:00:00Z'),
            1,
            staffIds[2],
          );
        }
        await createClaim(
          ClaimStatus.SUBMITTED,
          new Date('2026-12-01T00:00:00Z'),
        );
        await expect(service.countOverdueAssessments(staff, now)).resolves.toBe(
          baseline + expected,
        );
      },
    );

    it.each([ClaimStatus.SUBMITTED, ClaimStatus.ASSESSMENT])(
      'uses the supplied instant and strict SLA boundary for %s',
      async (status) => {
        await createClaim(status, new Date(cutoff.getTime() - 1));
        await createClaim(status, cutoff);
        await createClaim(status, new Date(cutoff.getTime() + 1));
        await expect(
          new DashboardService(prisma, 48).countOverdueAssessments(
            {
              staffId: staffIds[0],
              role: StaffRole.STORE_STAFF,
              storeIds: [storeIds[0]],
            },
            now,
          ),
        ).resolves.toBe(1);
      },
    );

    it('uses the injected SLA and caller reference time rather than fixed values', async () => {
      await createClaim(
        ClaimStatus.SUBMITTED,
        new Date('2026-12-08T00:00:00Z'),
      );
      const staff = {
        staffId: staffIds[0],
        role: StaffRole.STORE_STAFF,
        storeIds: [storeIds[0]],
      };
      await expect(
        new DashboardService(prisma, 24).countOverdueAssessments(staff, now),
      ).resolves.toBe(1);
      await expect(
        new DashboardService(prisma, 48).countOverdueAssessments(staff, now),
      ).resolves.toBe(0);
      await expect(
        new DashboardService(prisma, 24).countOverdueAssessments(
          staff,
          new Date('2026-12-09T00:00:00Z'),
        ),
      ).resolves.toBe(0);
    });

    it.each([StaffRole.STORE_STAFF, StaffRole.SUPPORT_STAFF])(
      'returns zero for %s without store assignments',
      async (role) => {
        await createClaim(
          ClaimStatus.SUBMITTED,
          new Date('2026-12-01T00:00:00Z'),
        );
        await expect(
          new DashboardService(prisma, 48).countOverdueAssessments(
            {
              staffId: staffIds[0],
              role,
              storeIds: [],
            },
            now,
          ),
        ).resolves.toBe(0);
      },
    );

    it('reads overdue records through the supplied transaction before commit', async () => {
      const service = new DashboardService(prisma, 48);
      const staff = {
        staffId: staffIds[0],
        role: StaffRole.STORE_STAFF,
        storeIds: [storeIds[0]],
      };
      const rollback = new Error('Fictional overdue-count rollback');
      await expect(
        prisma.$transaction(async (tx) => {
          await tx.claim.create({
            data: {
              purchaseRecordId: purchaseIds[0],
              submittedById: staffIds[0],
              type: ClaimType.WARRANTY,
              description: 'Fictional overdue transaction.',
              createdAt: new Date('2026-12-01T00:00:00Z'),
            },
          });
          await expect(
            service.countOverdueAssessments(staff, now, tx),
          ).resolves.toBe(1);
          await expect(
            service.countOverdueAssessments(staff, now),
          ).resolves.toBe(0);
          throw rollback;
        }),
      ).rejects.toBe(rollback);
    });
  });

  describe('Scoped claim counts by status', () => {
    it.each([
      { role: StaffRole.ADMIN, expected: [3, 3, 3, 2, 3] },
      { role: StaffRole.STORE_STAFF, expected: [2, 1, 1, 1, 2] },
      { role: StaffRole.SUPPORT_STAFF, expected: [2, 1, 1, 1, 2] },
      { role: StaffRole.WAREHOUSE_STAFF, expected: [1, 1, 2, 1, 2] },
    ])(
      'counts each status within $role scope, including unassigned and resolved records',
      async ({ role, expected }) => {
        const statuses = [
          ClaimStatus.SUBMITTED,
          ClaimStatus.ASSESSMENT,
          ClaimStatus.DECISION_PENDING,
          ClaimStatus.ACTION_IN_PROGRESS,
          ClaimStatus.RESOLVED,
        ];
        const service = new DashboardService(prisma, 48);
        const staff = {
          staffId:
            role === StaffRole.WAREHOUSE_STAFF ? staffIds[1] : staffIds[0],
          role,
          storeIds: [storeIds[0]],
        };
        const baseline = await service.countClaimsByStatus(staff);
        const counts = [
          [2, 1, 1, 1, 2],
          [1, 2, 1, 1, 1],
        ];
        for (const store of [0, 1]) {
          for (const [index, status] of statuses.entries()) {
            for (let number = 0; number < counts[store][index]; number++) {
              const assessor = store === 0 ? staffIds[1] : staffIds[2];
              await createClaim(
                status,
                cutoff,
                store,
                store === 0 && status === ClaimStatus.SUBMITTED && number === 1
                  ? null
                  : assessor,
              );
            }
          }
        }
        await createClaim(ClaimStatus.DECISION_PENDING, cutoff, 1, staffIds[1]);
        const result = await service.countClaimsByStatus(staff);
        for (const [index, status] of statuses.entries()) {
          expect(result[status]).toBe(baseline[status] + expected[index]);
        }
        expect(
          result.SUBMITTED +
            result.ASSESSMENT +
            result.DECISION_PENDING +
            result.ACTION_IN_PROGRESS,
        ).toBe(await service.countOpenClaims(staff));
      },
    );

    it('keeps absent statuses at zero when only one status exists', async () => {
      await createClaim(ClaimStatus.ASSESSMENT, cutoff);
      await expect(
        new DashboardService(prisma, 48).countClaimsByStatus({
          staffId: staffIds[0],
          role: StaffRole.STORE_STAFF,
          storeIds: [storeIds[0]],
        }),
      ).resolves.toEqual({
        SUBMITTED: 0,
        ASSESSMENT: 1,
        DECISION_PENDING: 0,
        ACTION_IN_PROGRESS: 0,
        RESOLVED: 0,
      });
    });

    it.each([StaffRole.STORE_STAFF, StaffRole.SUPPORT_STAFF])(
      'returns five zeros for %s without store assignments',
      async (role) => {
        await createClaim(ClaimStatus.SUBMITTED, cutoff);
        await expect(
          new DashboardService(prisma, 48).countClaimsByStatus({
            staffId: staffIds[0],
            role,
            storeIds: [],
          }),
        ).resolves.toEqual({
          SUBMITTED: 0,
          ASSESSMENT: 0,
          DECISION_PENDING: 0,
          ACTION_IN_PROGRESS: 0,
          RESOLVED: 0,
        });
      },
    );

    it('includes uncommitted groups only through the supplied transaction', async () => {
      const service = new DashboardService(prisma, 48);
      const staff = {
        staffId: staffIds[0],
        role: StaffRole.STORE_STAFF,
        storeIds: [storeIds[0]],
      };
      const rollback = new Error('Fictional status-count rollback');
      await expect(
        prisma.$transaction(async (tx) => {
          await tx.claim.create({
            data: {
              purchaseRecordId: purchaseIds[0],
              submittedById: staffIds[0],
              type: ClaimType.WARRANTY,
              description: 'Fictional grouping transaction.',
            },
          });
          expect((await service.countClaimsByStatus(staff, tx)).SUBMITTED).toBe(
            1,
          );
          expect((await service.countClaimsByStatus(staff)).SUBMITTED).toBe(0);
          throw rollback;
        }),
      ).rejects.toBe(rollback);
      expect((await service.countClaimsByStatus(staff)).SUBMITTED).toBe(0);
    });
  });

  describe('Scoped open-claim counts', () => {
    it.each([
      { role: StaffRole.ADMIN, expected: 8 },
      { role: StaffRole.STORE_STAFF, expected: 4 },
      { role: StaffRole.SUPPORT_STAFF, expected: 4 },
      { role: StaffRole.WAREHOUSE_STAFF, expected: 4 },
    ])(
      'counts all open statuses within $role scope, excluding resolution',
      async ({ role, expected }) => {
        const service = new DashboardService(prisma, 48);
        const staff = {
          staffId:
            role === StaffRole.WAREHOUSE_STAFF ? staffIds[1] : staffIds[0],
          role,
          storeIds: [storeIds[0]],
        };
        const baseline = await service.countOpenClaims(staff);
        for (const status of Object.values(ClaimStatus)) {
          await createClaim(status, cutoff, 0, staffIds[1]);
          await createClaim(status, cutoff, 1, staffIds[2]);
        }
        await expect(service.countOpenClaims(staff)).resolves.toBe(
          baseline + expected,
        );
      },
    );

    it.each([StaffRole.STORE_STAFF, StaffRole.SUPPORT_STAFF])(
      'returns zero with no assigned stores for %s',
      async (role) => {
        await createClaim(ClaimStatus.SUBMITTED, cutoff);
        await expect(
          new DashboardService(prisma, 48).countOpenClaims({
            staffId: staffIds[0],
            role,
            storeIds: [],
          }),
        ).resolves.toBe(0);
      },
    );

    it('returns zero when the permitted store has only resolved claims', async () => {
      await createClaim(ClaimStatus.RESOLVED, cutoff);
      await expect(
        new DashboardService(prisma, 48).countOpenClaims({
          staffId: staffIds[0],
          role: StaffRole.STORE_STAFF,
          storeIds: [storeIds[0]],
        }),
      ).resolves.toBe(0);
    });

    it('reads uncommitted transaction state only when the caller supplies that transaction', async () => {
      const service = new DashboardService(prisma, 48);
      const staff = {
        staffId: staffIds[0],
        role: StaffRole.STORE_STAFF,
        storeIds: [storeIds[0]],
      };
      const rollback = new Error('Fictional rollback after count verification');
      await expect(
        prisma.$transaction(async (tx) => {
          await tx.claim.create({
            data: {
              purchaseRecordId: purchaseIds[0],
              submittedById: staffIds[0],
              type: ClaimType.WARRANTY,
              description: 'Fictional uncommitted dashboard claim.',
            },
          });
          await expect(service.countOpenClaims(staff, tx)).resolves.toBe(1);
          await expect(service.countOpenClaims(staff)).resolves.toBe(0);
          throw rollback;
        }),
      ).rejects.toBe(rollback);
      await expect(service.countOpenClaims(staff)).resolves.toBe(0);
    });
  });

  describe('Role-specific work queues', () => {
    const cases = [
      {
        role: StaffRole.ADMIN,
        expected: [
          'unassigned-submission',
          'assigned-decision',
          'other-store-unassigned-submission',
          'other-store-unassigned-decision',
          'other-store-assigned-decision',
        ],
      },
      {
        role: StaffRole.WAREHOUSE_STAFF,
        expected: [
          'assigned-submission',
          'assigned-assessment',
          'assigned-action',
          'other-store-assigned-assessment',
        ],
      },
      {
        role: StaffRole.STORE_STAFF,
        expected: [
          'unassigned-submission',
          'assigned-submission',
          'assigned-assessment',
          'assigned-decision',
          'assigned-action',
          'another-assessor-action',
          'unassigned-assessment',
        ],
      },
      {
        role: StaffRole.SUPPORT_STAFF,
        expected: [
          'unassigned-submission',
          'assigned-submission',
          'assigned-assessment',
          'assigned-decision',
          'assigned-action',
          'another-assessor-action',
          'unassigned-assessment',
        ],
      },
    ];

    async function populateQueueCases() {
      const entries = [
        {
          label: 'unassigned-submission',
          status: ClaimStatus.SUBMITTED,
          store: 0,
          assessor: null,
        },
        {
          label: 'assigned-submission',
          status: ClaimStatus.SUBMITTED,
          store: 0,
          assessor: staffIds[1],
        },
        {
          label: 'assigned-assessment',
          status: ClaimStatus.ASSESSMENT,
          store: 0,
          assessor: staffIds[1],
        },
        {
          label: 'assigned-decision',
          status: ClaimStatus.DECISION_PENDING,
          store: 0,
          assessor: staffIds[1],
        },
        {
          label: 'assigned-action',
          status: ClaimStatus.ACTION_IN_PROGRESS,
          store: 0,
          assessor: staffIds[1],
        },
        {
          label: 'resolved',
          status: ClaimStatus.RESOLVED,
          store: 0,
          assessor: staffIds[1],
        },
        {
          label: 'other-store-unassigned-submission',
          status: ClaimStatus.SUBMITTED,
          store: 1,
          assessor: null,
        },
        {
          label: 'other-store-another-assessor-submission',
          status: ClaimStatus.SUBMITTED,
          store: 1,
          assessor: staffIds[2],
        },
        {
          label: 'other-store-assigned-assessment',
          status: ClaimStatus.ASSESSMENT,
          store: 1,
          assessor: staffIds[1],
        },
        {
          label: 'other-store-unassigned-decision',
          status: ClaimStatus.DECISION_PENDING,
          store: 1,
          assessor: null,
        },
        {
          label: 'another-assessor-action',
          status: ClaimStatus.ACTION_IN_PROGRESS,
          store: 0,
          assessor: staffIds[2],
        },
        {
          label: 'unassigned-assessment',
          status: ClaimStatus.ASSESSMENT,
          store: 0,
          assessor: null,
        },
        {
          label: 'other-store-assigned-decision',
          status: ClaimStatus.DECISION_PENDING,
          store: 1,
          assessor: staffIds[1],
        },
      ];
      const ids: Record<string, string> = {};
      for (const entry of entries) {
        const claim = await createClaim(
          entry.status,
          cutoff,
          entry.store,
          entry.assessor,
        );
        ids[entry.label] = claim.id;
      }
      return ids;
    }

    it.each(cases)(
      'loads the $role preview with safe fields and deterministic timestamp ties',
      async ({ role, expected }) => {
        const ids = await populateQueueCases();
        const staff = {
          staffId:
            role === StaffRole.WAREHOUSE_STAFF ? staffIds[1] : staffIds[0],
          role,
          storeIds: [storeIds[0]],
        };
        const result = await new DashboardService(prisma, 48).findWorkQueue(
          staff,
        );
        expect(result.map((claim) => claim.id)).toEqual(
          expected.map((label) => ids[label]).sort(),
        );
        await expect(
          new DashboardService(prisma, 48).countWorkQueue(staff),
        ).resolves.toBe(expected.length);
        for (const item of result) {
          expect(Object.keys(item).sort()).toEqual([
            'createdAt',
            'id',
            'purchaseRecord',
            'status',
            'type',
          ]);
          expect(item.createdAt).toEqual(cutoff);
          const label = Object.entries(ids).find(
            ([, id]) => id === item.id,
          )?.[0];
          const storeIndex = label?.startsWith('other-store') ? 1 : 0;
          const store = await prisma.store.findUniqueOrThrow({
            where: { id: storeIds[storeIndex] },
          });
          expect(item.purchaseRecord).toEqual({
            device: { serialNumber: `DASH-${deviceIds[storeIndex]}` },
            store: { code: store.code, name: store.name },
          });
        }
      },
    );

    it('orders older submissions first rather than using insertion order', async () => {
      const newest = await createClaim(
        ClaimStatus.SUBMITTED,
        new Date(cutoff.getTime() + 2),
      );
      const oldest = await createClaim(ClaimStatus.SUBMITTED, cutoff);
      const middle = await createClaim(
        ClaimStatus.SUBMITTED,
        new Date(cutoff.getTime() + 1),
      );
      const items = await new DashboardService(prisma, 48).findWorkQueue({
        staffId: staffIds[0],
        role: StaffRole.ADMIN,
        storeIds: [],
      });
      expect(items.map((claim) => claim.id)).toEqual([
        oldest.id,
        middle.id,
        newest.id,
      ]);
    });

    it('limits tied submissions to ten stable IDs across repeated calls', async () => {
      const ids: string[] = [];
      for (let number = 0; number < 15; number++) {
        ids.push((await createClaim(ClaimStatus.SUBMITTED, cutoff)).id);
      }
      const service = new DashboardService(prisma, 48);
      const staff = {
        staffId: staffIds[0],
        role: StaffRole.ADMIN,
        storeIds: [],
      };
      const expected = ids.sort().slice(0, 10);
      await expect(service.countWorkQueue(staff)).resolves.toBe(15);
      expect(
        (await service.findWorkQueue(staff)).map((claim) => claim.id),
      ).toEqual(expected);
      expect(
        (await service.findWorkQueue(staff)).map((claim) => claim.id),
      ).toEqual(expected);
    });

    it.each([StaffRole.STORE_STAFF, StaffRole.SUPPORT_STAFF])(
      'returns an empty preview for %s without store assignments',
      async (role) => {
        await populateQueueCases();
        await expect(
          new DashboardService(prisma, 48).findWorkQueue({
            staffId: staffIds[0],
            role,
            storeIds: [],
          }),
        ).resolves.toEqual([]);
        await expect(
          new DashboardService(prisma, 48).countWorkQueue({
            staffId: staffIds[0],
            role,
            storeIds: [],
          }),
        ).resolves.toBe(0);
      },
    );

    it('returns an empty admin preview when no assignment or decision work matches', async () => {
      await createClaim(ClaimStatus.ASSESSMENT, cutoff, 0, staffIds[1]);
      await expect(
        new DashboardService(prisma, 48).findWorkQueue({
          staffId: staffIds[0],
          role: StaffRole.ADMIN,
          storeIds: [],
        }),
      ).resolves.toEqual([]);
    });

    it('reads queue items from the supplied uncommitted transaction', async () => {
      const service = new DashboardService(prisma, 48);
      const staff = {
        staffId: staffIds[0],
        role: StaffRole.STORE_STAFF,
        storeIds: [storeIds[0]],
      };
      const rollback = new Error('Fictional work queue rollback');
      await expect(
        prisma.$transaction(async (tx) => {
          const created = await tx.claim.create({
            data: {
              purchaseRecordId: purchaseIds[0],
              submittedById: staffIds[0],
              type: ClaimType.WARRANTY,
              description: 'Fictional queue transaction.',
            },
          });
          expect(
            (await service.findWorkQueue(staff, tx)).map((claim) => claim.id),
          ).toEqual([created.id]);
          await expect(service.findWorkQueue(staff)).resolves.toEqual([]);
          await expect(service.countWorkQueue(staff, tx)).resolves.toBe(1);
          await expect(service.countWorkQueue(staff)).resolves.toBe(0);
          throw rollback;
        }),
      ).rejects.toBe(rollback);
    });

    it.each(cases)(
      'selects only documented queue entries within $role scope',
      async ({ role, expected }) => {
        const ids = await populateQueueCases();
        const staff = {
          staffId:
            role === StaffRole.WAREHOUSE_STAFF ? staffIds[1] : staffIds[0],
          role,
          storeIds: [storeIds[0]],
        };
        const result = await matching({
          AND: [getClaimReadScope(staff), getDashboardQueueFilter(role)],
        });
        expect(result.map((claim) => claim.id).sort()).toEqual(
          expected.map((label) => ids[label]).sort(),
        );
      },
    );

    it.each([StaffRole.STORE_STAFF, StaffRole.SUPPORT_STAFF])(
      'keeps an empty store assignment empty for %s',
      async (role) => {
        await populateQueueCases();
        const scope = getClaimReadScope({
          staffId: staffIds[0],
          role,
          storeIds: [],
        });
        await expect(
          matching({ AND: [scope, getDashboardQueueFilter(role)] }),
        ).resolves.toEqual([]);
      },
    );
  });

  it.each([ClaimStatus.SUBMITTED, ClaimStatus.ASSESSMENT])(
    'uses a strict millisecond boundary for %s',
    async (status) => {
      const overdue = await createClaim(status, new Date(cutoff.getTime() - 1));
      await createClaim(status, cutoff);
      await createClaim(status, new Date(cutoff.getTime() + 1));
      await expect(matching()).resolves.toEqual([{ id: overdue.id }]);
    },
  );

  it.each([
    ClaimStatus.DECISION_PENDING,
    ClaimStatus.ACTION_IN_PROGRESS,
    ClaimStatus.RESOLVED,
  ])('excludes %s regardless of claim age', async (status) => {
    await createClaim(status, new Date('2026-01-01T00:00:00Z'));
    await expect(matching()).resolves.toEqual([]);
  });

  it('uses the configured target rather than hard-coding 48 hours', async () => {
    const claim = await createClaim(
      ClaimStatus.SUBMITTED,
      new Date('2026-12-08T00:00:00Z'),
    );
    await expect(
      matching(getOverdueAssessmentFilter(now, 24)),
    ).resolves.toEqual([{ id: claim.id }]);
    await expect(
      matching(getOverdueAssessmentFilter(now, 48)),
    ).resolves.toEqual([]);
  });

  it.each([StaffRole.STORE_STAFF, StaffRole.SUPPORT_STAFF])(
    'preserves store scope when combined for %s',
    async (role) => {
      const permitted = await createClaim(
        ClaimStatus.ASSESSMENT,
        new Date('2026-12-01T00:00:00Z'),
      );
      await createClaim(
        ClaimStatus.SUBMITTED,
        new Date('2026-12-01T00:00:00Z'),
        1,
      );
      const scope = getClaimReadScope({
        staffId: staffIds[0],
        role,
        storeIds: [storeIds[0]],
      });
      await expect(
        matching({ AND: [scope, getOverdueAssessmentFilter(now, 48)] }),
      ).resolves.toEqual([{ id: permitted.id }]);
    },
  );

  it('preserves warehouse assignment scope when combined', async () => {
    const permitted = await createClaim(
      ClaimStatus.SUBMITTED,
      new Date('2026-12-01T00:00:00Z'),
      0,
      staffIds[1],
    );
    await createClaim(
      ClaimStatus.SUBMITTED,
      new Date('2026-12-01T00:00:00Z'),
      0,
      staffIds[2],
    );
    await createClaim(ClaimStatus.SUBMITTED, new Date('2026-12-01T00:00:00Z'));
    const scope = getClaimReadScope({
      staffId: staffIds[1],
      role: StaffRole.WAREHOUSE_STAFF,
      storeIds: [],
    });
    await expect(
      matching({ AND: [scope, getOverdueAssessmentFilter(now, 48)] }),
    ).resolves.toEqual([{ id: permitted.id }]);
  });

  it('returns no overdue claims for staff without store assignments', async () => {
    await createClaim(ClaimStatus.SUBMITTED, new Date('2026-12-01T00:00:00Z'));
    const scope = getClaimReadScope({
      staffId: staffIds[0],
      role: StaffRole.STORE_STAFF,
      storeIds: [],
    });
    await expect(
      matching({ AND: [scope, getOverdueAssessmentFilter(now, 48)] }),
    ).resolves.toEqual([]);
  });
});

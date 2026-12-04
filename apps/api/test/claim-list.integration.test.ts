import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
} from '@jest/globals';
import type { StaffAccess } from '../src/auth/staff-access.service.js';
import { ClaimsService } from '../src/claims/claims.service.js';
import { PrismaService } from '../src/database/prisma.service.js';
import {
  ClaimStatus,
  ClaimType,
  StaffRole,
} from '../src/generated/prisma/enums.js';
import { loadTestDatabaseUrl } from './helpers/test-database.js';

describe('Scoped claim reads with PostgreSQL', () => {
  let prisma: PrismaService;
  let service: ClaimsService;
  let storeIds: string[] = [];
  let deviceIds: string[] = [];
  let purchaseIds: string[] = [];
  let staffIds: string[] = [];
  let claimIds: string[] = [];
  const roles = [
    StaffRole.STORE_STAFF,
    StaffRole.SUPPORT_STAFF,
    StaffRole.WAREHOUSE_STAFF,
    StaffRole.WAREHOUSE_STAFF,
    StaffRole.ADMIN,
  ];
  const timestamp = new Date('2030-12-03T04:00:00.000Z');

  beforeAll(async () => {
    prisma = new PrismaService(loadTestDatabaseUrl());
    await prisma.$connect();
    service = new ClaimsService(prisma, 14);
  });

  beforeEach(async () => {
    storeIds = [randomUUID(), randomUUID()];
    deviceIds = [randomUUID(), randomUUID()];
    purchaseIds = [randomUUID(), randomUUID()];
    staffIds = roles.map(() => randomUUID());
    claimIds = Array.from({ length: 5 }, () => randomUUID());
    await prisma.store.createMany({
      data: storeIds.map((id, index) => ({
        id,
        code: `T-${randomUUID().slice(0, 8)}`,
        name: `Fictional List Store ${index}`,
      })),
    });
    await prisma.staffProfile.createMany({
      data: roles.map((role, index) => ({
        id: staffIds[index],
        authUserId: randomUUID(),
        role,
        isActive: true,
        displayName: 'Fictional List Staff',
      })),
    });
    await prisma.device.createMany({
      data: deviceIds.map((id) => ({
        id,
        serialNumber: `LIST-${id}`,
        brand: 'Fictional Devices',
        modelName: 'List Demo',
      })),
    });
    await prisma.purchaseRecord.createMany({
      data: purchaseIds.map((id, index) => ({
        id,
        deviceId: deviceIds[index],
        storeId: storeIds[index],
        purchasedOn: new Date('2026-12-01T00:00:00Z'),
        warrantyMonths: 12,
      })),
    });
    // Seed work-queue states directly. This does not exercise or authorise status transitions.
    const statuses = [
      ClaimStatus.SUBMITTED,
      ClaimStatus.ASSESSMENT,
      ClaimStatus.SUBMITTED,
      ClaimStatus.DECISION_PENDING,
      ClaimStatus.RESOLVED,
    ];
    await prisma.claim.createMany({
      data: claimIds.map((id, index) => ({
        id,
        purchaseRecordId: purchaseIds[index === 2 || index === 3 ? 1 : 0],
        submittedById: staffIds[0],
        type: ClaimType.WARRANTY,
        description: 'Fictional list fixture',
        status: statuses[index],
        assignedAssessorId:
          index === 1 || index === 2
            ? staffIds[2]
            : index === 3
              ? staffIds[3]
              : null,
        resolvedAt: index === 4 ? timestamp : null,
        createdAt: index === 0 ? new Date('2030-12-02T04:00:00Z') : timestamp,
      })),
    });
  });

  afterEach(async () => {
    await prisma.claim.deleteMany({ where: { id: { in: claimIds } } });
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

  function access(index = 0, stores = [storeIds[0]]): StaffAccess {
    // Authentication and assignment resolution are tested separately.
    return { staffId: staffIds[index], role: roles[index], storeIds: stores };
  }

  function ordered(ids: string[]) {
    return [...ids].sort((a, b) => {
      if (a === claimIds[0]) return 1;
      if (b === claimIds[0]) return -1;
      return a < b ? 1 : -1;
    });
  }

  describe('Claim details', () => {
    it.each([0, 1])(
      'returns complete selected details for assigned store profile %s',
      async (index) => {
        const result = await service.findDetails(claimIds[0], access(index));
        expect(result).toEqual({
          id: claimIds[0],
          type: ClaimType.WARRANTY,
          status: ClaimStatus.SUBMITTED,
          description: 'Fictional list fixture',
          version: 1,
          createdAt: new Date('2030-12-02T04:00:00Z'),
          updatedAt: expect.any(Date),
          resolvedAt: null,
          purchaseRecord: {
            id: purchaseIds[0],
            purchasedOn: new Date('2026-12-01T00:00:00Z'),
            warrantyMonths: 12,
            device: {
              serialNumber: `LIST-${deviceIds[0]}`,
              brand: 'Fictional Devices',
              modelName: 'List Demo',
            },
            store: { code: expect.any(String), name: 'Fictional List Store 0' },
          },
        });
      },
    );

    it.each([0, 1])(
      'hides cross-store and missing claims behind the same 404 for profile %s',
      async (index) => {
        for (const id of [claimIds[2], randomUUID()]) {
          await expect(
            service.findDetails(id, access(index)),
          ).rejects.toMatchObject({
            status: 404,
            response: {
              statusCode: 404,
              error: 'Not Found',
              message: 'Claim not found',
            },
          });
        }
      },
    );

    it.each([0, 1])(
      'denies store profile %s without assignments even for a known UUID',
      async (index) => {
        await expect(
          service.findDetails(claimIds[0], access(index, [])),
        ).rejects.toMatchObject({ status: 404 });
      },
    );

    it('allows warehouse staff to read their assigned claim in another store without store assignments', async () => {
      const result = await service.findDetails(claimIds[2], access(2, []));
      expect(result.id).toBe(claimIds[2]);
      expect(result.purchaseRecord.id).toBe(purchaseIds[1]);
    });

    it.each([0, 3])(
      'denies warehouse access to unassigned or other-assessor claim %s despite store membership',
      async (index) => {
        await expect(
          service.findDetails(claimIds[index], access(2, storeIds)),
        ).rejects.toMatchObject({ status: 404 });
      },
    );

    it.each([0, 2])(
      'allows Admin to find the exact claim %s without store assignments',
      async (index) => {
        expect(
          (await service.findDetails(claimIds[index], access(4, []))).id,
        ).toBe(claimIds[index]);
      },
    );

    it('returns 404 for a missing Admin target even when other claims exist', async () => {
      await expect(
        service.findDetails(randomUUID(), access(4, [])),
      ).rejects.toMatchObject({ status: 404, message: 'Claim not found' });
    });

    it('preserves the resolution instant for a resolved claim', async () => {
      const result = await service.findDetails(claimIds[4], access());
      expect(result.status).toBe(ClaimStatus.RESOLVED);
      expect(result.resolvedAt).toEqual(timestamp);
    });

    it('uses the current resolved store scope on subsequent detail requests', async () => {
      expect((await service.findDetails(claimIds[0], access())).id).toBe(
        claimIds[0],
      );
      await expect(
        service.findDetails(claimIds[0], access(0, [storeIds[1]])),
      ).rejects.toMatchObject({ status: 404 });
      expect(
        (await service.findDetails(claimIds[2], access(0, [storeIds[1]]))).id,
      ).toBe(claimIds[2]);
    });

    it('follows a changed assessor assignment rather than retaining the previous access', async () => {
      expect((await service.findDetails(claimIds[1], access(2, []))).id).toBe(
        claimIds[1],
      );
      // Fixture mutation verifies read permissions, not an assignment API.
      await prisma.claim.update({
        where: { id: claimIds[1] },
        data: { assignedAssessorId: staffIds[3] },
      });
      await expect(
        service.findDetails(claimIds[1], access(2, [])),
      ).rejects.toMatchObject({ status: 404 });
      expect((await service.findDetails(claimIds[1], access(3, []))).id).toBe(
        claimIds[1],
      );
    });
  });

  it.each([0, 1])(
    'scopes store/support profile %s through its purchase store and returns only summary fields',
    async (index) => {
      const result = await service.list(
        { page: 1, pageSize: 20 },
        access(index),
      );
      expect(result.total).toBe(3);
      expect(result.items.map((item) => item.id)).toEqual(
        ordered([claimIds[0], claimIds[1], claimIds[4]]),
      );
      expect(result.page).toBe(1);
      expect(result.pageSize).toBe(20);
      for (const item of result.items) {
        expect(Object.keys(item).sort()).toEqual([
          'createdAt',
          'id',
          'purchaseRecord',
          'status',
          'type',
        ]);
        expect(item.purchaseRecord.device).toEqual({
          serialNumber: `LIST-${deviceIds[0]}`,
        });
        expect(item.purchaseRecord.store.name).toBe('Fictional List Store 0');
        expect(Object.keys(item.purchaseRecord.store).sort()).toEqual([
          'code',
          'name',
        ]);
      }
    },
  );

  it.each([0, 1])(
    'returns no rows or count for store/support profile %s without assignments',
    async (index) => {
      expect(
        await service.list({ page: 1, pageSize: 20 }, access(index, [])),
      ).toEqual({ items: [], total: 0, page: 1, pageSize: 20 });
    },
  );

  it('returns warehouse work across stores only for the assigned assessor', async () => {
    const result = await service.list({ page: 1, pageSize: 20 }, access(2, []));
    expect(result.items.map((item) => item.id)).toEqual(
      ordered([claimIds[1], claimIds[2]]),
    );
    expect(result.total).toBe(2);
  });

  it('does not grant warehouse access through store membership or another assessor', async () => {
    const result = await service.list(
      { page: 1, pageSize: 20 },
      access(3, storeIds),
    );
    expect(result.items.map((item) => item.id)).toEqual([claimIds[3]]);
    expect(result.total).toBe(1);
  });

  it('allows Admin across stores without assignments and counts every visible claim', async () => {
    const result = await service.list(
      { page: 1, pageSize: 100 },
      access(4, []),
    );
    // Other suites may leave unrelated rows; only compare our own fixture IDs.
    expect(
      result.items
        .filter((item) => claimIds.includes(item.id))
        .map((item) => item.id),
    ).toEqual(ordered(claimIds));
    expect(result.total).toBe(await prisma.claim.count());
  });

  it.each([0, 2])(
    'combines status filtering with profile %s scope for both rows and count',
    async (index) => {
      const result = await service.list(
        { page: 1, pageSize: 20, status: ClaimStatus.SUBMITTED },
        access(index),
      );
      expect(result.items.map((item) => item.id)).toEqual([
        claimIds[index === 0 ? 0 : 2],
      ]);
      expect(result.total).toBe(1);
    },
  );

  it('does not count matching statuses from an inaccessible store', async () => {
    expect(
      await service.list(
        { page: 1, pageSize: 20, status: ClaimStatus.DECISION_PENDING },
        access(),
      ),
    ).toEqual({ items: [], total: 0, page: 1, pageSize: 20 });
  });

  it('paginates equal timestamps deterministically without overlap and retains the full scoped count', async () => {
    const first = await service.list({ page: 1, pageSize: 2 }, access());
    const second = await service.list({ page: 2, pageSize: 2 }, access());
    expect([...first.items, ...second.items].map((item) => item.id)).toEqual(
      ordered([claimIds[0], claimIds[1], claimIds[4]]),
    );
    expect(first.items).toHaveLength(2);
    expect(second.items).toHaveLength(1);
    expect(first.total).toBe(3);
    expect(second.total).toBe(3);
    expect(second.page).toBe(2);
  });

  it('returns an empty out-of-range page without losing its scoped total', async () => {
    expect(await service.list({ page: 10, pageSize: 20 }, access())).toEqual({
      items: [],
      total: 3,
      page: 10,
      pageSize: 20,
    });
  });

  it('uses the current store scope on each call', async () => {
    expect(
      (await service.list({ page: 1, pageSize: 20 }, access())).total,
    ).toBe(3);
    const moved = await service.list(
      { page: 1, pageSize: 20 },
      access(0, [storeIds[1]]),
    );
    expect(moved.items.map((item) => item.id)).toEqual(
      ordered([claimIds[2], claimIds[3]]),
    );
    expect(moved.total).toBe(2);
  });
});

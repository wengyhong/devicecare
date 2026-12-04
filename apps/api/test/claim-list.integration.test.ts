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
  ClaimHistoryAction,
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
    await prisma.claimHistory.deleteMany({
      where: { claimId: { in: claimIds } },
    });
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

  describe('Assignable assessor directory', () => {
    it('returns only active warehouse staff and orders matching names by ID', async () => {
      const result = await service.listAssignableAssessors(access(4, []));
      const fixtureEntries = result.filter((entry) =>
        staffIds.includes(entry.id),
      );
      expect(fixtureEntries).toEqual(
        [staffIds[2], staffIds[3]]
          .sort()
          .map((id) => ({ id, displayName: 'Fictional List Staff' })),
      );
      expect(
        fixtureEntries.every(
          (entry) => Object.keys(entry).sort().join(',') === 'displayName,id',
        ),
      ).toBe(true);
    });
    it('orders names before using IDs as a tie breaker', async () => {
      await prisma.staffProfile.update({
        where: { id: staffIds[2] },
        data: { displayName: 'Z Fictional Assessor' },
      });
      await prisma.staffProfile.update({
        where: { id: staffIds[3] },
        data: { displayName: 'A Fictional Assessor' },
      });
      const result = await service.listAssignableAssessors(access(4, []));
      expect(
        result
          .filter((entry) => staffIds.includes(entry.id))
          .map((entry) => entry.id),
      ).toEqual([staffIds[3], staffIds[2]]);
    });
    it('excludes warehouse profiles that are inactive', async () => {
      await prisma.staffProfile.updateMany({
        where: { id: { in: [staffIds[2], staffIds[3]] } },
        data: { isActive: false },
      });
      const result = await service.listAssignableAssessors(access(4, []));
      expect(result.filter((entry) => staffIds.includes(entry.id))).toEqual([]);
    });
  });

  describe('Assessor assignment transactions', () => {
    beforeEach(async () => {
      await prisma.claimHistory.create({
        data: {
          claimId: claimIds[0],
          actorId: staffIds[0],
          claimVersion: 1,
          action: ClaimHistoryAction.CLAIM_SUBMITTED,
          fromStatus: null,
          toStatus: ClaimStatus.SUBMITTED,
          changes: { description: 'Fictional assignment fixture' },
        },
      });
    });

    it('persists initial assignment and reassignment with consecutive audit versions', async () => {
      const first = await service.assignAssessor(
        claimIds[0],
        { assessorId: staffIds[2], expectedVersion: 1 },
        access(4, []),
      );
      expect(first).toMatchObject({
        version: 2,
        status: ClaimStatus.SUBMITTED,
        assignedAssessorId: staffIds[2],
      });
      expect(
        (await service.findDetails(claimIds[0], access(4, [])))
          .assignedAssessor,
      ).toEqual({ id: staffIds[2], displayName: 'Fictional List Staff' });
      await service.assignAssessor(
        claimIds[0],
        { assessorId: staffIds[3], expectedVersion: 2 },
        access(4, []),
      );
      expect(
        await prisma.claim.findUnique({ where: { id: claimIds[0] } }),
      ).toMatchObject({
        version: 3,
        status: ClaimStatus.SUBMITTED,
        assignedAssessorId: staffIds[3],
      });
      const history = await prisma.claimHistory.findMany({
        where: { claimId: claimIds[0] },
        orderBy: { claimVersion: 'asc' },
      });
      expect(history.map((entry) => entry.claimVersion)).toEqual([1, 2, 3]);
      expect(history[1]).toMatchObject({
        actorId: staffIds[4],
        action: ClaimHistoryAction.ASSESSOR_ASSIGNED,
        fromStatus: ClaimStatus.SUBMITTED,
        toStatus: ClaimStatus.SUBMITTED,
        changes: { previousAssessorId: null, assignedAssessorId: staffIds[2] },
      });
      expect(history[2]).toMatchObject({
        actorId: staffIds[4],
        changes: {
          previousAssessorId: staffIds[2],
          assignedAssessorId: staffIds[3],
        },
      });
      expect(
        (await service.findDetails(claimIds[0], access(4, [])))
          .assignedAssessor,
      ).toEqual({ id: staffIds[3], displayName: 'Fictional List Staff' });
      await expect(
        service.findDetails(claimIds[0], access(2, [])),
      ).rejects.toMatchObject({ status: 404 });
      expect(
        await service.findDetails(claimIds[0], access(3, [])),
      ).toMatchObject({ id: claimIds[0] });
    });

    it('does not update the claim timestamp or append history for an unchanged assignment', async () => {
      await service.assignAssessor(
        claimIds[0],
        { assessorId: staffIds[2], expectedVersion: 1 },
        access(4, []),
      );
      const before = await prisma.claim.findUniqueOrThrow({
        where: { id: claimIds[0] },
      });
      await service.assignAssessor(
        claimIds[0],
        { assessorId: staffIds[2], expectedVersion: 2 },
        access(4, []),
      );
      expect(
        await prisma.claim.findUniqueOrThrow({ where: { id: claimIds[0] } }),
      ).toEqual(before);
      expect(
        await prisma.claimHistory.count({ where: { claimId: claimIds[0] } }),
      ).toBe(2);
    });

    it.each([
      { role: StaffRole.WAREHOUSE_STAFF, isActive: false },
      { role: StaffRole.STORE_STAFF, isActive: true },
      { role: StaffRole.SUPPORT_STAFF, isActive: true },
      { role: StaffRole.ADMIN, isActive: true },
    ])(
      'rejects a target with role $role and active $isActive without writes',
      async ({ role, isActive }) => {
        await prisma.staffProfile.update({
          where: { id: staffIds[2] },
          data: { role, isActive },
        });
        await expect(
          service.assignAssessor(
            claimIds[0],
            { assessorId: staffIds[2], expectedVersion: 1 },
            access(4, []),
          ),
        ).rejects.toMatchObject({ status: 404 });
        expect(
          await prisma.claim.findUniqueOrThrow({ where: { id: claimIds[0] } }),
        ).toMatchObject({ version: 1, assignedAssessorId: null });
        expect(
          await prisma.claimHistory.count({ where: { claimId: claimIds[0] } }),
        ).toBe(1);
      },
    );

    it('rejects a nonexistent target without changing the claim', async () => {
      await expect(
        service.assignAssessor(
          claimIds[0],
          { assessorId: randomUUID(), expectedVersion: 1 },
          access(4, []),
        ),
      ).rejects.toMatchObject({ status: 404 });
      expect(
        await prisma.claim.findUniqueOrThrow({ where: { id: claimIds[0] } }),
      ).toMatchObject({ version: 1, assignedAssessorId: null });
      expect(
        await prisma.claimHistory.count({ where: { claimId: claimIds[0] } }),
      ).toBe(1);
    });

    it('rolls back the assignment when the history actor foreign key fails', async () => {
      const before = await prisma.claim.findUniqueOrThrow({
        where: { id: claimIds[0] },
      });
      // A nonexistent actor deliberately forces the history INSERT to fail after
      // the conditional UPDATE. Authentication is tested separately.
      await expect(
        service.assignAssessor(
          claimIds[0],
          { assessorId: staffIds[2], expectedVersion: 1 },
          { ...access(4, []), staffId: randomUUID() },
        ),
      ).rejects.toMatchObject({ code: 'P2003' });
      expect(
        await prisma.claim.findUniqueOrThrow({ where: { id: claimIds[0] } }),
      ).toEqual(before);
      expect(
        await prisma.claimHistory.count({ where: { claimId: claimIds[0] } }),
      ).toBe(1);
    });

    it('accepts only one competing assignment for the same expected version', async () => {
      const results = await Promise.allSettled([
        service.assignAssessor(
          claimIds[0],
          { assessorId: staffIds[2], expectedVersion: 1 },
          access(4, []),
        ),
        service.assignAssessor(
          claimIds[0],
          { assessorId: staffIds[3], expectedVersion: 1 },
          access(4, []),
        ),
      ]);
      expect(
        results.filter((result) => result.status === 'fulfilled'),
      ).toHaveLength(1);
      const rejected = results.filter((result) => result.status === 'rejected');
      expect(rejected).toHaveLength(1);
      expect(rejected[0]?.reason).toMatchObject({ status: 409 });
      const saved = await prisma.claim.findUniqueOrThrow({
        where: { id: claimIds[0] },
      });
      expect(saved).toMatchObject({
        version: 2,
        status: ClaimStatus.SUBMITTED,
      });
      expect([staffIds[2], staffIds[3]]).toContain(saved.assignedAssessorId);
      const history = await prisma.claimHistory.findMany({
        where: { claimId: claimIds[0] },
        orderBy: { claimVersion: 'asc' },
      });
      expect(history.map((entry) => entry.claimVersion)).toEqual([1, 2]);
      expect(history[1]?.changes).toEqual({
        previousAssessorId: null,
        assignedAssessorId: saved.assignedAssessorId,
      });
    });
  });

  describe('Claim history', () => {
    beforeEach(async () => {
      // Seed events with identical timestamps to verify version ordering. This is fixture
      // setup, not an implementation of the assessment transition.
      await prisma.claim.update({
        where: { id: claimIds[0] },
        data: { version: 2, status: ClaimStatus.ASSESSMENT },
      });
      await prisma.claimHistory.createMany({
        data: [
          {
            claimId: claimIds[0],
            actorId: staffIds[2],
            claimVersion: 2,
            action: ClaimHistoryAction.ASSESSMENT_STARTED,
            fromStatus: ClaimStatus.SUBMITTED,
            toStatus: ClaimStatus.ASSESSMENT,
            changes: { findings: 'Fictional assessment fixture' },
            createdAt: timestamp,
          },
          {
            claimId: claimIds[0],
            actorId: staffIds[0],
            claimVersion: 1,
            action: ClaimHistoryAction.CLAIM_SUBMITTED,
            fromStatus: null,
            toStatus: ClaimStatus.SUBMITTED,
            changes: {
              policyVersion: 'v1',
              nested: { checked: true },
              previous: null,
            },
            createdAt: timestamp,
          },
        ],
      });
    });
    it.each([0, 1, 4])(
      'returns ordered events and limited actor fields for permitted profile %s',
      async (index) => {
        const result = await service.findHistory(claimIds[0], access(index));
        expect(result.map((entry) => entry.claimVersion)).toEqual([2, 1]);
        expect(result[1]).toMatchObject({
          fromStatus: null,
          toStatus: ClaimStatus.SUBMITTED,
          changes: {
            policyVersion: 'v1',
            nested: { checked: true },
            previous: null,
          },
        });
        expect(result[1].actor).toEqual({
          id: staffIds[0],
          displayName: 'Fictional List Staff',
        });
        expect(result[0].actor).toEqual({
          id: staffIds[2],
          displayName: 'Fictional List Staff',
        });
      },
    );
    it.each([0, 1])(
      'denies cross-store history for profile %s even for the original submitter',
      async (index) => {
        await expect(
          service.findHistory(claimIds[0], access(index, [storeIds[1]])),
        ).rejects.toMatchObject({ status: 404 });
      },
    );
    it('returns an empty history for an authorised existing claim without events', async () => {
      expect(await service.findHistory(claimIds[1], access())).toEqual([]);
    });
    it('permits the assigned warehouse assessor and denies store membership alone', async () => {
      await prisma.claim.update({
        where: { id: claimIds[0] },
        data: { assignedAssessorId: staffIds[2] },
      });
      expect(
        await service.findHistory(claimIds[0], access(2, [])),
      ).toHaveLength(2);
      await expect(
        service.findHistory(claimIds[0], access(3, storeIds)),
      ).rejects.toMatchObject({ status: 404 });
    });
    it('follows reassignment rather than past authorship of an event', async () => {
      await prisma.claim.update({
        where: { id: claimIds[0] },
        data: { assignedAssessorId: staffIds[3] },
      });
      await expect(
        service.findHistory(claimIds[0], access(2, [])),
      ).rejects.toMatchObject({ status: 404 });
      expect(
        await service.findHistory(claimIds[0], access(3, [])),
      ).toHaveLength(2);
    });
    it('does not grant history access with no store assignments', async () => {
      await expect(
        service.findHistory(claimIds[0], access(0, [])),
      ).rejects.toMatchObject({ status: 404 });
    });
    it('returns 404 for a missing Admin target rather than an empty history', async () => {
      await expect(
        service.findHistory(randomUUID(), access(4, [])),
      ).rejects.toMatchObject({ status: 404, message: 'Claim not found' });
    });
  });

  describe('Claim details', () => {
    it.each([0, 1, 4])(
      'includes the current assigned profile for permitted role %s even if that assessor is now inactive',
      async (index) => {
        await prisma.staffProfile.update({
          where: { id: staffIds[2] },
          data: { isActive: false },
        });
        const result = await service.findDetails(claimIds[1], access(index));
        expect(result.assignedAssessor).toEqual({
          id: staffIds[2],
          displayName: 'Fictional List Staff',
        });
      },
    );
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
          assignedAssessor: null,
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

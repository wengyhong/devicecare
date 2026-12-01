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
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient, type Prisma } from '../src/generated/prisma/client.js';
import {
  ClaimHistoryAction,
  ClaimStatus,
  ClaimType,
  StaffRole,
} from '../src/generated/prisma/enums.js';
import { loadTestDatabaseUrl } from './helpers/test-database.js';

describe('ClaimHistory database behaviour', () => {
  let prisma: PrismaClient;
  let storeId: string | undefined;
  let deviceId: string | undefined;
  let purchaseId: string | undefined;
  let staffIds: string[] = [];
  let claimIds: string[] = [];
  let anotherActorId: string;
  let data: {
    claimId: string;
    actorId: string;
    claimVersion: number;
    action: ClaimHistoryAction;
    fromStatus: ClaimStatus | null;
    toStatus: ClaimStatus;
    changes: Prisma.InputJsonObject;
  };

  beforeAll(async () => {
    const databaseUrl = loadTestDatabaseUrl();
    prisma = new PrismaClient({
      adapter: new PrismaPg({ connectionString: databaseUrl }),
    });
    await prisma.$connect();
  });

  beforeEach(async () => {
    storeId = undefined;
    deviceId = undefined;
    purchaseId = undefined;
    staffIds = [];
    claimIds = [];

    const store = await prisma.store.create({
      data: {
        code: `T-${randomUUID().slice(0, 8)}`,
        name: 'Fictional History Store',
      },
    });
    storeId = store.id;

    const device = await prisma.device.create({
      data: {
        serialNumber: `DEMO-${randomUUID().toUpperCase()}`,
        brand: 'Fictional Devices',
        modelName: 'History Demo One',
      },
    });
    deviceId = device.id;

    const purchase = await prisma.purchaseRecord.create({
      data: {
        deviceId: device.id,
        storeId: store.id,
        purchasedOn: new Date('2026-11-27T00:00:00.000Z'),
        warrantyMonths: 12,
      },
    });
    purchaseId = purchase.id;

    const submitter = await prisma.staffProfile.create({
      data: {
        authUserId: randomUUID(),
        displayName: 'Fictional History Submitter',
        role: StaffRole.STORE_STAFF,
      },
    });
    staffIds.push(submitter.id);

    const anotherActor = await prisma.staffProfile.create({
      data: {
        authUserId: randomUUID(),
        displayName: 'Fictional History Actor',
        role: StaffRole.ADMIN,
      },
    });
    staffIds.push(anotherActor.id);
    anotherActorId = anotherActor.id;

    const claim = await prisma.claim.create({
      data: {
        purchaseRecordId: purchase.id,
        submittedById: submitter.id,
        type: ClaimType.WARRANTY,
        description: 'Fictional claim used to test history storage.',
      },
    });
    claimIds.push(claim.id);

    data = {
      claimId: claim.id,
      actorId: submitter.id,
      claimVersion: 1,
      action: ClaimHistoryAction.CLAIM_SUBMITTED,
      fromStatus: null,
      toStatus: ClaimStatus.SUBMITTED,
      changes: {
        description: {
          before: null,
          after: 'Fictional claim used to test history storage.',
        },
      },
    };
  });

  afterEach(async () => {
    if (!prisma) return;

    await prisma.claimHistory.deleteMany({
      where: {
        OR: [{ claimId: { in: claimIds } }, { actorId: { in: staffIds } }],
      },
    });
    await prisma.claim.deleteMany({ where: { id: { in: claimIds } } });
    if (purchaseId) {
      await prisma.purchaseRecord.deleteMany({ where: { id: purchaseId } });
    }
    if (deviceId) {
      await prisma.device.deleteMany({ where: { id: deviceId } });
    }
    if (storeId) {
      await prisma.store.deleteMany({ where: { id: storeId } });
    }
    await prisma.staffProfile.deleteMany({ where: { id: { in: staffIds } } });
  });

  afterAll(async () => {
    await prisma?.$disconnect();
  });

  it('persists submission history with a null previous status and nested JSONB changes', async () => {
    const changes = {
      ...data.changes,
      tags: ['fictional', 'test'],
      requiresReview: true,
      attempt: 0,
      note: null,
      recordedAt: '2026-11-30T04:00:00.123Z',
    };
    const created = await prisma.claimHistory.create({
      data: { ...data, changes },
    });
    const stored = await prisma.claimHistory.findUnique({
      where: { id: created.id },
      include: { actor: true, claim: true },
    });

    expect(stored).toMatchObject({
      ...data,
      id: created.id,
      changes,
      createdAt: created.createdAt,
      actor: { id: data.actorId },
      claim: { id: data.claimId },
    });
    expect(created.createdAt).toBeInstanceOf(Date);
  });

  it('permits assignment history with the same before and after status', async () => {
    const created = await prisma.claimHistory.create({
      data: {
        ...data,
        claimVersion: 2,
        actorId: anotherActorId,
        action: ClaimHistoryAction.ASSESSOR_ASSIGNED,
        fromStatus: ClaimStatus.SUBMITTED,
        toStatus: ClaimStatus.SUBMITTED,
        changes: {
          assignedAssessorId: { before: null, after: anotherActorId },
        },
      },
    });

    expect(
      await prisma.claimHistory.findUnique({ where: { id: created.id } }),
    ).toEqual(created);
    expect(created.fromStatus).toBe(created.toStatus);
  });

  it('retains multiple history versions for a claim in explicit version order', async () => {
    const first = await prisma.claimHistory.create({ data });
    const second = await prisma.claimHistory.create({
      data: {
        ...data,
        claimVersion: 2,
        actorId: anotherActorId,
        action: ClaimHistoryAction.ASSESSOR_ASSIGNED,
        fromStatus: ClaimStatus.SUBMITTED,
        changes: {
          assignedAssessorId: { before: null, after: anotherActorId },
        },
      },
    });

    const claim = await prisma.claim.findUnique({
      where: { id: data.claimId },
      include: { history: { orderBy: { claimVersion: 'asc' } } },
    });

    expect(claim?.history).toEqual([first, second]);
  });

  it('allows the same version number for different claims and the same actor', async () => {
    const originalClaim = await prisma.claim.findUniqueOrThrow({
      where: { id: data.claimId },
    });
    const anotherClaim = await prisma.claim.create({
      data: {
        purchaseRecordId: originalClaim.purchaseRecordId,
        submittedById: data.actorId,
        type: ClaimType.WARRANTY,
        description: 'Another fictional claim used as a history fixture.',
      },
    });
    claimIds.push(anotherClaim.id);

    const first = await prisma.claimHistory.create({ data });
    const second = await prisma.claimHistory.create({
      data: { ...data, claimId: anotherClaim.id },
    });

    const actor = await prisma.staffProfile.findUnique({
      where: { id: data.actorId },
      include: { claimHistory: true },
    });

    expect(actor?.claimHistory).toHaveLength(2);
    expect(actor?.claimHistory.map((history) => history.id)).toEqual(
      expect.arrayContaining([first.id, second.id]),
    );
  });

  // Direct updates below test database constraints, not append-only application rules.
  it('rejects duplicate claim/version pairs on inserts and updates', async () => {
    const original = await prisma.claimHistory.create({ data });

    await expect(
      prisma.claimHistory.create({
        data: {
          ...data,
          actorId: anotherActorId,
          changes: { duplicate: true },
        },
      }),
    ).rejects.toMatchObject({ code: 'P2002' });
    expect(
      await prisma.claimHistory.count({ where: { claimId: data.claimId } }),
    ).toBe(1);

    const later = await prisma.claimHistory.create({
      data: {
        ...data,
        claimVersion: 2,
        action: ClaimHistoryAction.ASSESSOR_ASSIGNED,
        fromStatus: ClaimStatus.SUBMITTED,
        changes: {
          assignedAssessorId: { before: null, after: anotherActorId },
        },
      },
    });

    await expect(
      prisma.claimHistory.update({
        where: { id: later.id },
        data: { claimVersion: 1 },
      }),
    ).rejects.toMatchObject({ code: 'P2002' });

    expect(
      await prisma.claimHistory.findMany({
        where: { claimId: data.claimId },
        orderBy: { claimVersion: 'asc' },
      }),
    ).toEqual([original, later]);
  });

  it.each([0, -1])(
    'rejects claimVersion=%i on inserts and updates',
    async (claimVersion) => {
      await expect(
        prisma.claimHistory.create({ data: { ...data, claimVersion } }),
      ).rejects.toThrow();
      expect(
        await prisma.claimHistory.count({ where: { claimId: data.claimId } }),
      ).toBe(0);

      const original = await prisma.claimHistory.create({ data });
      await expect(
        prisma.claimHistory.update({
          where: { id: original.id },
          data: { claimVersion },
        }),
      ).rejects.toThrow();

      expect(
        await prisma.claimHistory.findUnique({ where: { id: original.id } }),
      ).toEqual(original);
    },
  );

  it.each(['claimId', 'actorId'] as const)(
    'rejects nonexistent %s references on inserts and updates',
    async (missingField) => {
      const invalid = { [missingField]: randomUUID() };

      await expect(
        prisma.claimHistory.create({ data: { ...data, ...invalid } }),
      ).rejects.toMatchObject({ code: 'P2003' });
      expect(
        await prisma.claimHistory.count({ where: { claimId: data.claimId } }),
      ).toBe(0);

      const original = await prisma.claimHistory.create({ data });
      await expect(
        prisma.claimHistory.update({
          where: { id: original.id },
          data: invalid,
        }),
      ).rejects.toMatchObject({ code: 'P2003' });

      expect(
        await prisma.claimHistory.findUnique({ where: { id: original.id } }),
      ).toEqual(original);
    },
  );

  it.each(['claim', 'actor'] as const)(
    'prevents deleting the %s referenced by history',
    async (parent) => {
      // This actor has no Claim submitter/assessor reference, isolating the history FK.
      const history = await prisma.claimHistory.create({
        data: { ...data, actorId: anotherActorId },
      });
      const deletion =
        parent === 'claim'
          ? prisma.claim.delete({ where: { id: data.claimId } })
          : prisma.staffProfile.delete({ where: { id: anotherActorId } });

      await expect(deletion).rejects.toMatchObject({ code: 'P2003' });
      expect(
        await prisma.claimHistory.findUnique({ where: { id: history.id } }),
      ).toEqual(history);
    },
  );
});

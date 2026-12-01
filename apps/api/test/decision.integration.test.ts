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
import { PrismaClient } from '../src/generated/prisma/client.js';
import {
  ClaimStatus,
  ClaimType,
  DecisionOutcome,
  StaffRole,
} from '../src/generated/prisma/enums.js';
import { loadTestDatabaseUrl } from './helpers/test-database.js';

describe('Decision database behaviour', () => {
  let prisma: PrismaClient;
  let storeId: string | undefined;
  let deviceId: string | undefined;
  let purchaseId: string | undefined;
  let staffIds: string[] = [];
  let claimIds: string[] = [];
  let submitterId: string;
  let data: {
    claimId: string;
    decidedById: string;
    outcome: DecisionOutcome;
    rejectionReason: string | null;
  };

  const validDecisions = [
    { outcome: DecisionOutcome.REPAIR, rejectionReason: null },
    { outcome: DecisionOutcome.REPLACEMENT, rejectionReason: null },
    {
      outcome: DecisionOutcome.REJECTION,
      rejectionReason: 'Fictional inspection found an excluded cause.',
    },
  ];

  const invalidNonRejections = [
    DecisionOutcome.REPAIR,
    DecisionOutcome.REPLACEMENT,
  ].flatMap((outcome) =>
    ['', ' ', 'Fictional rejection reason.'].map((rejectionReason) => ({
      outcome,
      rejectionReason,
    })),
  );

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
        name: 'Fictional Decision Store',
      },
    });
    storeId = store.id;

    const device = await prisma.device.create({
      data: {
        serialNumber: `DEMO-${randomUUID().toUpperCase()}`,
        brand: 'Fictional Devices',
        modelName: 'Decision Demo One',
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
        displayName: 'Fictional Decision Submitter',
        role: StaffRole.STORE_STAFF,
      },
    });
    staffIds.push(submitter.id);
    submitterId = submitter.id;

    const decider = await prisma.staffProfile.create({
      data: {
        authUserId: randomUUID(),
        displayName: 'Fictional Decision Author',
        role: StaffRole.ADMIN,
      },
    });
    staffIds.push(decider.id);

    const claim = await prisma.claim.create({
      data: {
        purchaseRecordId: purchase.id,
        submittedById: submitter.id,
        type: ClaimType.WARRANTY,
        status: ClaimStatus.DECISION_PENDING,
        description: 'Fictional claim used to test decision storage.',
      },
    });
    claimIds.push(claim.id);

    data = {
      claimId: claim.id,
      decidedById: decider.id,
      outcome: DecisionOutcome.REPAIR,
      rejectionReason: null,
    };
  });

  afterEach(async () => {
    if (!prisma) return;

    await prisma.decision.deleteMany({
      where: {
        OR: [{ claimId: { in: claimIds } }, { decidedById: { in: staffIds } }],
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

  it.each(validDecisions)(
    'persists $outcome with a consistent rejection reason and author links',
    async (decision) => {
      expect(
        await prisma.claim.findUnique({
          where: { id: data.claimId },
          include: { decision: true },
        }),
      ).toMatchObject({ decision: null });

      const created = await prisma.decision.create({
        data: { ...data, ...decision },
      });

      expect(
        await prisma.decision.findUnique({ where: { id: created.id } }),
      ).toEqual(created);
      expect(created).toMatchObject({ ...data, ...decision });
      expect(created.createdAt).toBeInstanceOf(Date);

      expect(
        await prisma.claim.findUnique({
          where: { id: data.claimId },
          include: { decision: { include: { decidedBy: true } } },
        }),
      ).toMatchObject({
        decision: {
          id: created.id,
          decidedBy: { id: data.decidedById },
        },
      });
    },
  );

  // Direct SQL-backed model writes test constraints, not permission or revision APIs.
  it.each(validDecisions)(
    'accepts an update supplying a consistent $outcome and reason together',
    async (decision) => {
      const initial = await prisma.decision.create({
        data: {
          ...data,
          ...(decision.outcome === DecisionOutcome.REJECTION
            ? validDecisions[0]
            : validDecisions[2]),
        },
      });

      await prisma.decision.update({
        where: { id: initial.id },
        data: decision,
      });

      expect(
        await prisma.decision.findUnique({ where: { id: initial.id } }),
      ).toMatchObject(decision);
    },
  );

  it.each([null, '', ' ', '\t', '\n', ' \t\r\n '])(
    'rejects rejection reason %j on inserts and updates',
    async (rejectionReason) => {
      const invalid = { outcome: DecisionOutcome.REJECTION, rejectionReason };

      await expect(
        prisma.decision.create({ data: { ...data, ...invalid } }),
      ).rejects.toThrow();
      expect(
        await prisma.decision.count({ where: { claimId: data.claimId } }),
      ).toBe(0);

      const original = await prisma.decision.create({ data });
      await expect(
        prisma.decision.update({ where: { id: original.id }, data: invalid }),
      ).rejects.toThrow();

      expect(
        await prisma.decision.findUnique({ where: { id: original.id } }),
      ).toEqual(original);
    },
  );

  it.each(invalidNonRejections)(
    'rejects a non-null reason for $outcome on inserts and updates ($rejectionReason)',
    async (invalid) => {
      await expect(
        prisma.decision.create({ data: { ...data, ...invalid } }),
      ).rejects.toThrow();
      expect(
        await prisma.decision.count({ where: { claimId: data.claimId } }),
      ).toBe(0);

      const original = await prisma.decision.create({
        data: { ...data, ...validDecisions[2] },
      });
      await expect(
        prisma.decision.update({ where: { id: original.id }, data: invalid }),
      ).rejects.toThrow();

      expect(
        await prisma.decision.findUnique({ where: { id: original.id } }),
      ).toEqual(original);
    },
  );

  it.each([
    ['text surrounded by whitespace', ' \tFictional policy exclusion.\n '],
    ['maximum-length reason', 'F'.repeat(2000)],
  ])('accepts a rejection with %s', async (_label, rejectionReason) => {
    const created = await prisma.decision.create({
      data: { ...data, outcome: DecisionOutcome.REJECTION, rejectionReason },
    });

    expect(
      await prisma.decision.findUnique({ where: { id: created.id } }),
    ).toMatchObject({ outcome: DecisionOutcome.REJECTION, rejectionReason });
  });

  it('rejects reasons beyond 2000 characters on inserts and updates', async () => {
    const invalid = {
      outcome: DecisionOutcome.REJECTION,
      rejectionReason: 'F'.repeat(2001),
    };

    await expect(
      prisma.decision.create({ data: { ...data, ...invalid } }),
    ).rejects.toMatchObject({ code: 'P2000' });
    expect(
      await prisma.decision.count({ where: { claimId: data.claimId } }),
    ).toBe(0);

    const original = await prisma.decision.create({ data });
    await expect(
      prisma.decision.update({ where: { id: original.id }, data: invalid }),
    ).rejects.toMatchObject({ code: 'P2000' });
    expect(
      await prisma.decision.findUnique({ where: { id: original.id } }),
    ).toEqual(original);
  });

  it('rejects a second decision for a claim even with a different author', async () => {
    const original = await prisma.decision.create({ data });
    const anotherAuthor = await prisma.staffProfile.create({
      data: {
        authUserId: randomUUID(),
        displayName: 'Fictional Alternative Decision Author',
        role: StaffRole.ADMIN,
      },
    });
    staffIds.push(anotherAuthor.id);

    await expect(
      prisma.decision.create({
        data: {
          ...data,
          decidedById: anotherAuthor.id,
          outcome: DecisionOutcome.REPLACEMENT,
        },
      }),
    ).rejects.toMatchObject({ code: 'P2002' });

    expect(
      await prisma.decision.count({ where: { claimId: data.claimId } }),
    ).toBe(1);
    expect(
      await prisma.decision.findUnique({ where: { claimId: data.claimId } }),
    ).toEqual(original);
  });

  it('allows one author to record decisions for different claims', async () => {
    const originalClaim = await prisma.claim.findUniqueOrThrow({
      where: { id: data.claimId },
    });
    const anotherClaim = await prisma.claim.create({
      data: {
        purchaseRecordId: originalClaim.purchaseRecordId,
        submittedById: submitterId,
        type: ClaimType.WARRANTY,
        status: ClaimStatus.DECISION_PENDING,
        description: 'Another fictional claim used as a database fixture.',
      },
    });
    claimIds.push(anotherClaim.id);

    const first = await prisma.decision.create({ data });
    const second = await prisma.decision.create({
      data: { ...data, claimId: anotherClaim.id },
    });

    const author = await prisma.staffProfile.findUnique({
      where: { id: data.decidedById },
      include: { decisions: true },
    });

    expect(author?.decisions).toHaveLength(2);
    expect(author?.decisions.map((decision) => decision.id)).toEqual(
      expect.arrayContaining([first.id, second.id]),
    );
  });

  it.each(['claimId', 'decidedById'] as const)(
    'rejects nonexistent %s references on inserts and updates',
    async (missingField) => {
      const invalid = { [missingField]: randomUUID() };

      await expect(
        prisma.decision.create({ data: { ...data, ...invalid } }),
      ).rejects.toMatchObject({ code: 'P2003' });
      expect(
        await prisma.decision.count({ where: { claimId: data.claimId } }),
      ).toBe(0);

      const original = await prisma.decision.create({ data });
      await expect(
        prisma.decision.update({ where: { id: original.id }, data: invalid }),
      ).rejects.toMatchObject({ code: 'P2003' });

      expect(
        await prisma.decision.findUnique({ where: { id: original.id } }),
      ).toEqual(original);
    },
  );

  it.each(['claim', 'author'] as const)(
    'prevents deleting the %s referenced by a decision',
    async (parent) => {
      const decision = await prisma.decision.create({ data });
      const deletion =
        parent === 'claim'
          ? prisma.claim.delete({ where: { id: data.claimId } })
          : prisma.staffProfile.delete({ where: { id: data.decidedById } });

      await expect(deletion).rejects.toMatchObject({ code: 'P2003' });
      expect(
        await prisma.decision.findUnique({ where: { id: decision.id } }),
      ).toEqual(decision);
    },
  );
});

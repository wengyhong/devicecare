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
  StaffRole,
} from '../src/generated/prisma/enums.js';
import { loadTestDatabaseUrl } from './helpers/test-database.js';

describe('Claim database behaviour', () => {
  let prisma: PrismaClient;
  let storeId: string | undefined;
  let deviceId: string | undefined;
  let purchaseId: string | undefined;
  let staffIds: string[] = [];
  let assessorId: string;
  let data: {
    purchaseRecordId: string;
    submittedById: string;
    type: ClaimType;
    description: string;
  };

  const resolutionTime = new Date('2026-11-30T02:30:00.123Z');
  const statuses = Object.values(ClaimStatus);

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

    const store = await prisma.store.create({
      data: {
        code: `T-${randomUUID().slice(0, 8)}`,
        name: 'Fictional Claim Store',
      },
    });
    storeId = store.id;

    const device = await prisma.device.create({
      data: {
        serialNumber: `DEMO-${randomUUID().toUpperCase()}`,
        brand: 'Fictional Devices',
        modelName: 'Claim Demo One',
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
        displayName: 'Fictional Claim Submitter',
        role: StaffRole.STORE_STAFF,
      },
    });
    staffIds.push(submitter.id);

    const assessor = await prisma.staffProfile.create({
      data: {
        authUserId: randomUUID(),
        displayName: 'Fictional Claim Assessor',
        role: StaffRole.WAREHOUSE_STAFF,
      },
    });
    staffIds.push(assessor.id);
    assessorId = assessor.id;

    data = {
      purchaseRecordId: purchase.id,
      submittedById: submitter.id,
      type: ClaimType.WARRANTY,
      description: 'Fictional device does not power on.',
    };
  });

  afterEach(async () => {
    if (!prisma) return;

    if (purchaseId) {
      await prisma.claim.deleteMany({
        where: { purchaseRecordId: purchaseId },
      });
    }
    if (staffIds.length > 0) {
      await prisma.claim.deleteMany({
        where: {
          OR: [
            { submittedById: { in: staffIds } },
            { assignedAssessorId: { in: staffIds } },
          ],
        },
      });
    }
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

  it.each(Object.values(ClaimType))(
    'persists a %s claim with Submitted defaults and its owning store',
    async (type) => {
      const created = await prisma.claim.create({ data: { ...data, type } });

      expect(created).toMatchObject({
        ...data,
        type,
        status: ClaimStatus.SUBMITTED,
        version: 1,
        resolvedAt: null,
        assignedAssessorId: null,
      });

      const stored = await prisma.claim.findUnique({
        where: { id: created.id },
        include: {
          purchaseRecord: { include: { store: true } },
          submittedBy: true,
        },
      });

      expect(stored).toMatchObject({
        id: created.id,
        purchaseRecord: { store: { id: storeId } },
        submittedBy: { id: data.submittedById },
      });
    },
  );

  it('keeps the submitter separate from the assessor and permits clearing assignment', async () => {
    const created = await prisma.claim.create({
      data: { ...data, assignedAssessorId: assessorId },
    });

    expect(
      await prisma.claim.findUnique({
        where: { id: created.id },
        include: { submittedBy: true, assignedAssessor: true },
      }),
    ).toMatchObject({
      submittedBy: { id: data.submittedById },
      assignedAssessor: { id: assessorId },
    });

    const unassigned = await prisma.claim.update({
      where: { id: created.id },
      data: { assignedAssessorId: null },
    });

    expect(unassigned.assignedAssessorId).toBeNull();
    expect(unassigned.submittedById).toBe(data.submittedById);
  });

  it('allows a purchase to have a resolved claim and a subsequent claim', async () => {
    const previous = await prisma.claim.create({
      data: {
        ...data,
        status: ClaimStatus.RESOLVED,
        resolvedAt: resolutionTime,
      },
    });
    const subsequent = await prisma.claim.create({ data });

    expect(subsequent.id).not.toBe(previous.id);
    expect(
      await prisma.purchaseRecord.findUnique({
        where: { id: data.purchaseRecordId },
        include: { claims: true },
      }),
    ).toMatchObject({
      claims: expect.arrayContaining([
        expect.objectContaining({ id: previous.id }),
        expect.objectContaining({ id: subsequent.id }),
      ]),
    });
    expect(
      await prisma.claim.count({
        where: { purchaseRecordId: data.purchaseRecordId },
      }),
    ).toBe(2);
  });

  it('accepts explicit positive claim versions', async () => {
    const created = await prisma.claim.create({
      data: { ...data, version: 2 },
    });
    const updated = await prisma.claim.update({
      where: { id: created.id },
      data: { version: 3 },
    });

    expect(created.version).toBe(2);
    expect(updated.version).toBe(3);
  });

  it.each([0, -1])(
    'rejects version=%i on inserts and updates',
    async (version) => {
      await expect(
        prisma.claim.create({ data: { ...data, version } }),
      ).rejects.toThrow();
      expect(
        await prisma.claim.count({
          where: { purchaseRecordId: data.purchaseRecordId },
        }),
      ).toBe(0);

      const original = await prisma.claim.create({ data });
      await expect(
        prisma.claim.update({ where: { id: original.id }, data: { version } }),
      ).rejects.toThrow();

      expect(
        await prisma.claim.findUnique({ where: { id: original.id } }),
      ).toEqual(original);
    },
  );

  // These direct database fixtures test row consistency, not workflow transitions.
  it.each(statuses)(
    'accepts a consistent resolution timestamp for %s on inserts and updates',
    async (status) => {
      const resolvedAt =
        status === ClaimStatus.RESOLVED ? resolutionTime : null;
      const created = await prisma.claim.create({
        data: { ...data, status, resolvedAt },
      });

      expect(
        await prisma.claim.findUnique({ where: { id: created.id } }),
      ).toMatchObject({ status, resolvedAt });

      const initial = await prisma.claim.create({ data });
      await prisma.claim.update({
        where: { id: initial.id },
        data: { status, resolvedAt },
      });

      expect(
        await prisma.claim.findUnique({ where: { id: initial.id } }),
      ).toMatchObject({ status, resolvedAt });
    },
  );

  it.each(statuses)(
    'rejects an inconsistent resolution timestamp for %s on inserts and updates',
    async (status) => {
      const resolvedAt =
        status === ClaimStatus.RESOLVED ? null : resolutionTime;

      await expect(
        prisma.claim.create({ data: { ...data, status, resolvedAt } }),
      ).rejects.toThrow();
      expect(
        await prisma.claim.count({
          where: { purchaseRecordId: data.purchaseRecordId },
        }),
      ).toBe(0);

      const original = await prisma.claim.create({ data });
      await expect(
        prisma.claim.update({
          where: { id: original.id },
          data: { status, resolvedAt },
        }),
      ).rejects.toThrow();

      expect(
        await prisma.claim.findUnique({ where: { id: original.id } }),
      ).toEqual(original);
    },
  );

  it.each(['purchaseRecordId', 'submittedById', 'assignedAssessorId'] as const)(
    'rejects nonexistent %s references on inserts and updates',
    async (missingField) => {
      const invalidReference = { [missingField]: randomUUID() };

      await expect(
        prisma.claim.create({ data: { ...data, ...invalidReference } }),
      ).rejects.toMatchObject({ code: 'P2003' });
      expect(
        await prisma.claim.count({
          where: { purchaseRecordId: data.purchaseRecordId },
        }),
      ).toBe(0);

      const original = await prisma.claim.create({
        data: { ...data, assignedAssessorId: assessorId },
      });
      await expect(
        prisma.claim.update({
          where: { id: original.id },
          data: invalidReference,
        }),
      ).rejects.toMatchObject({ code: 'P2003' });

      expect(
        await prisma.claim.findUnique({ where: { id: original.id } }),
      ).toEqual(original);
    },
  );

  it.each(['purchase', 'submitter', 'assessor'] as const)(
    'prevents deleting the %s referenced by a claim',
    async (parent) => {
      const claim = await prisma.claim.create({
        data: { ...data, assignedAssessorId: assessorId },
      });

      const deletion =
        parent === 'purchase'
          ? prisma.purchaseRecord.delete({
              where: { id: data.purchaseRecordId },
            })
          : prisma.staffProfile.delete({
              where: {
                id: parent === 'submitter' ? data.submittedById : assessorId,
              },
            });

      await expect(deletion).rejects.toMatchObject({ code: 'P2003' });
      expect(
        await prisma.claim.findUnique({ where: { id: claim.id } }),
      ).toEqual(claim);
    },
  );
});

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

describe('Assessment database behaviour', () => {
  let prisma: PrismaClient;
  let storeId: string | undefined;
  let deviceId: string | undefined;
  let purchaseId: string | undefined;
  let staffIds: string[] = [];
  let claimIds: string[] = [];
  let submitterId: string;
  let data: { claimId: string; assessorId: string; findings: string };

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
        name: 'Fictional Assessment Store',
      },
    });
    storeId = store.id;

    const device = await prisma.device.create({
      data: {
        serialNumber: `DEMO-${randomUUID().toUpperCase()}`,
        brand: 'Fictional Devices',
        modelName: 'Assessment Demo One',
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
        displayName: 'Fictional Assessment Submitter',
        role: StaffRole.STORE_STAFF,
      },
    });
    staffIds.push(submitter.id);
    submitterId = submitter.id;

    const assessor = await prisma.staffProfile.create({
      data: {
        authUserId: randomUUID(),
        displayName: 'Fictional Assessment Author',
        role: StaffRole.WAREHOUSE_STAFF,
      },
    });
    staffIds.push(assessor.id);

    const claim = await prisma.claim.create({
      data: {
        purchaseRecordId: purchase.id,
        submittedById: submitter.id,
        assignedAssessorId: assessor.id,
        type: ClaimType.WARRANTY,
        status: ClaimStatus.ASSESSMENT,
        description: 'Fictional device fails to start.',
      },
    });
    claimIds.push(claim.id);

    data = {
      claimId: claim.id,
      assessorId: assessor.id,
      findings: 'Fictional inspection confirms a power-board fault.',
    };
  });

  afterEach(async () => {
    if (!prisma) return;

    await prisma.assessment.deleteMany({
      where: {
        OR: [{ claimId: { in: claimIds } }, { assessorId: { in: staffIds } }],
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

  it.each([
    ['ordinary report', 'Fictional inspection confirms a power-board fault.'],
    ['maximum-length report', 'F'.repeat(4000)],
  ])(
    'persists an assessment with an %s and its claim/assessor links',
    async (_label, findings) => {
      expect(
        await prisma.claim.findUnique({
          where: { id: data.claimId },
          include: { assessment: true },
        }),
      ).toMatchObject({ assessment: null });

      const created = await prisma.assessment.create({
        data: { ...data, findings },
      });

      expect(
        await prisma.assessment.findUnique({ where: { id: created.id } }),
      ).toEqual(created);
      expect(created).toMatchObject({ ...data, findings });
      expect(created.createdAt).toBeInstanceOf(Date);

      expect(
        await prisma.claim.findUnique({
          where: { id: data.claimId },
          include: { assessment: { include: { assessor: true } } },
        }),
      ).toMatchObject({
        assessment: {
          id: created.id,
          assessor: { id: data.assessorId },
        },
      });
    },
  );

  it('rejects a second assessment for a claim even with a different assessor', async () => {
    const original = await prisma.assessment.create({ data });
    const otherAssessor = await prisma.staffProfile.create({
      data: {
        authUserId: randomUUID(),
        displayName: 'Fictional Alternative Assessor',
        role: StaffRole.WAREHOUSE_STAFF,
      },
    });
    staffIds.push(otherAssessor.id);

    await expect(
      prisma.assessment.create({
        data: {
          ...data,
          assessorId: otherAssessor.id,
          findings: 'Fictional alternative report.',
        },
      }),
    ).rejects.toMatchObject({ code: 'P2002' });

    expect(
      await prisma.assessment.count({ where: { claimId: data.claimId } }),
    ).toBe(1);
    expect(
      await prisma.assessment.findUnique({ where: { claimId: data.claimId } }),
    ).toEqual(original);
  });

  it('allows an assessor to record assessments for different claims', async () => {
    const secondClaim = await prisma.claim.create({
      data: {
        purchaseRecordId: purchaseId!,
        submittedById: submitterId,
        assignedAssessorId: data.assessorId,
        type: ClaimType.WARRANTY,
        status: ClaimStatus.ASSESSMENT,
        description: 'Another fictional claim used as a database fixture.',
      },
    });
    claimIds.push(secondClaim.id);

    const first = await prisma.assessment.create({ data });
    const second = await prisma.assessment.create({
      data: { ...data, claimId: secondClaim.id },
    });

    const assessor = await prisma.staffProfile.findUnique({
      where: { id: data.assessorId },
      include: { assessments: true },
    });

    expect(assessor?.assessments).toHaveLength(2);
    expect(assessor?.assessments.map((assessment) => assessment.id)).toEqual(
      expect.arrayContaining([first.id, second.id]),
    );
  });

  it.each(['claimId', 'assessorId'] as const)(
    'rejects nonexistent %s references on inserts and updates',
    async (missingField) => {
      const invalidReference = { [missingField]: randomUUID() };

      await expect(
        prisma.assessment.create({ data: { ...data, ...invalidReference } }),
      ).rejects.toMatchObject({ code: 'P2003' });
      expect(
        await prisma.assessment.count({ where: { claimId: data.claimId } }),
      ).toBe(0);

      const original = await prisma.assessment.create({ data });
      await expect(
        prisma.assessment.update({
          where: { id: original.id },
          data: invalidReference,
        }),
      ).rejects.toMatchObject({ code: 'P2003' });

      expect(
        await prisma.assessment.findUnique({ where: { id: original.id } }),
      ).toEqual(original);
    },
  );

  it.each(['claim', 'assessor'] as const)(
    'prevents deleting the %s referenced by an assessment',
    async (parent) => {
      const assessment = await prisma.assessment.create({ data });

      // Isolate the Assessment FK from Claim's separate assessor-assignment FK.
      await prisma.claim.update({
        where: { id: data.claimId },
        data: { assignedAssessorId: null },
      });

      const deletion =
        parent === 'claim'
          ? prisma.claim.delete({ where: { id: data.claimId } })
          : prisma.staffProfile.delete({ where: { id: data.assessorId } });

      await expect(deletion).rejects.toMatchObject({ code: 'P2003' });
      expect(
        await prisma.assessment.findUnique({ where: { id: assessment.id } }),
      ).toEqual(assessment);
    },
  );

  it('rejects findings beyond 4000 characters on inserts and updates', async () => {
    const findings = 'F'.repeat(4001);

    await expect(
      prisma.assessment.create({ data: { ...data, findings } }),
    ).rejects.toMatchObject({ code: 'P2000' });
    expect(
      await prisma.assessment.count({ where: { claimId: data.claimId } }),
    ).toBe(0);

    const original = await prisma.assessment.create({ data });
    await expect(
      prisma.assessment.update({
        where: { id: original.id },
        data: { findings },
      }),
    ).rejects.toMatchObject({ code: 'P2000' });
    expect(
      await prisma.assessment.findUnique({ where: { id: original.id } }),
    ).toEqual(original);
  });
});

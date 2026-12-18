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
  jest,
} from '@jest/globals';
import { ForbiddenException } from '@nestjs/common';
import { ClaimSummaryContextService } from '../src/ai/claim-summary-context.service.js';
import type { StaffAccess } from '../src/auth/staff-access.service.js';
import { ClaimsService } from '../src/claims/claims.service.js';
import { OutboxService } from '../src/automation/outbox.service.js';
import { PrismaService } from '../src/database/prisma.service.js';
import {
  ClaimHistoryAction,
  ClaimStatus,
  ClaimType,
  DecisionOutcome,
  OutboxStatus,
  StaffRole,
} from '../src/generated/prisma/enums.js';
import { loadTestDatabaseUrl } from './helpers/test-database.js';

describe('Claim submission purchase access with PostgreSQL', () => {
  let prisma: PrismaService;
  let service: ClaimsService;
  let storeIds: string[] = [];
  let deviceIds: string[] = [];
  let purchaseIds: string[] = [];
  let staff: StaffAccess;
  const purchasedOn = new Date('2026-12-01T00:00:00.000Z');

  beforeAll(async () => {
    prisma = new PrismaService(loadTestDatabaseUrl());
    await prisma.$connect();
    service = new ClaimsService(prisma, 14, new OutboxService());
  });

  beforeEach(async () => {
    storeIds = [randomUUID(), randomUUID()];
    deviceIds = [randomUUID(), randomUUID()];
    purchaseIds = [randomUUID(), randomUUID()];
    // The authentication boundary supplies this access; no Auth accounts are created.
    staff = {
      staffId: randomUUID(),
      role: StaffRole.STORE_STAFF,
      storeIds: [storeIds[0]],
    };
    await prisma.store.createMany({
      data: storeIds.map((id) => ({
        id,
        code: `T-${randomUUID().slice(0, 8)}`,
        name: 'Fictional Claim Store',
      })),
    });
    await prisma.device.createMany({
      data: deviceIds.map((id) => ({
        id,
        serialNumber: `CLAIM-${id}`,
        brand: 'Fictional Devices',
        modelName: 'Claim Demo',
      })),
    });
    await prisma.purchaseRecord.createMany({
      data: purchaseIds.map((id, index) => ({
        id,
        deviceId: deviceIds[index],
        storeId: storeIds[index],
        purchasedOn,
        warrantyMonths: 12,
      })),
    });
  });

  afterEach(async () => {
    await prisma.purchaseRecord.deleteMany({
      where: { id: { in: purchaseIds } },
    });
    await prisma.device.deleteMany({ where: { id: { in: deviceIds } } });
    await prisma.store.deleteMany({ where: { id: { in: storeIds } } });
  });

  afterAll(async () => {
    await prisma?.$disconnect();
  });

  describe('Scoped claim summary context', () => {
    let claimId: string;
    let contextService: ClaimSummaryContextService;

    beforeEach(async () => {
      claimId = randomUUID();
      contextService = new ClaimSummaryContextService(prisma);
      await prisma.staffProfile.create({
        data: {
          id: staff.staffId,
          authUserId: randomUUID(),
          displayName: 'Fictional Summary Staff',
          role: staff.role,
        },
      });
      await prisma.claim.create({
        data: {
          id: claimId,
          purchaseRecordId: purchaseIds[0],
          submittedById: staff.staffId,
          assignedAssessorId: staff.staffId,
          type: ClaimType.WARRANTY,
          description: 'Excluded claim notes',
        },
      });
    });

    afterEach(async () => {
      await prisma.claimHistory.deleteMany({ where: { claimId } });
      await prisma.assessment.deleteMany({ where: { claimId } });
      await prisma.decision.deleteMany({ where: { claimId } });
      await prisma.claim.deleteMany({ where: { id: claimId } });
      await prisma.staffProfile.deleteMany({ where: { id: staff.staffId } });
    });

    it('returns only the selected facts and the latest 20 history entries', async () => {
      const timestamp = (version: number) =>
        new Date(purchasedOn.getTime() + version * 1000);
      await prisma.assessment.create({
        data: {
          claimId,
          assessorId: staff.staffId,
          findings: 'Recorded findings',
        },
      });
      await prisma.decision.create({
        data: {
          claimId,
          decidedById: staff.staffId,
          outcome: DecisionOutcome.REJECTION,
          rejectionReason: 'Recorded reason',
        },
      });
      await prisma.claimHistory.createMany({
        data: Array.from({ length: 22 }, (_, i) => ({
          claimId,
          actorId: staff.staffId,
          claimVersion: i + 1,
          action: ClaimHistoryAction.ASSESSOR_ASSIGNED,
          fromStatus: ClaimStatus.SUBMITTED,
          toStatus: ClaimStatus.SUBMITTED,
          createdAt: timestamp(i + 1),
          changes: { excludedDetails: 'Fictional private data' },
        })),
      });
      await expect(contextService.findContext(claimId, staff)).resolves.toEqual(
        {
          status: ClaimStatus.SUBMITTED,
          assessment: { findings: 'Recorded findings' },
          decision: {
            outcome: DecisionOutcome.REJECTION,
            rejectionReason: 'Recorded reason',
          },
          history: Array.from({ length: 20 }, (_, i) => ({
            action: ClaimHistoryAction.ASSESSOR_ASSIGNED,
            fromStatus: ClaimStatus.SUBMITTED,
            toStatus: ClaimStatus.SUBMITTED,
            createdAt: timestamp(22 - i),
          })),
        },
      );
    });

    it('allows an assigned warehouse user and conceals the claim from an unassigned warehouse user', async () => {
      const warehouse = {
        ...staff,
        role: StaffRole.WAREHOUSE_STAFF,
        storeIds: [],
      };
      await expect(
        contextService.findContext(claimId, warehouse),
      ).resolves.toEqual({
        status: ClaimStatus.SUBMITTED,
        assessment: null,
        decision: null,
        history: [],
      });
      await expect(
        contextService.findContext(claimId, {
          ...warehouse,
          staffId: randomUUID(),
        }),
      ).rejects.toMatchObject({ status: 404, message: 'Claim not found' });
    });

    it('returns the same 404 for a different store and a missing claim', async () => {
      await expect(
        contextService.findContext(claimId, {
          ...staff,
          storeIds: [storeIds[1]],
        }),
      ).rejects.toMatchObject({ status: 404, message: 'Claim not found' });
      await expect(
        contextService.findContext(randomUUID(), staff),
      ).rejects.toMatchObject({ status: 404, message: 'Claim not found' });
    });
  });

  describe('Atomic claim creation', () => {
    beforeEach(async () => {
      // Freeze Date only; PostgreSQL networking and timers remain real.
      jest.useFakeTimers({
        now: new Date('2026-12-03T04:00:00.000Z'),
        doNotFake: [
          'hrtime',
          'nextTick',
          'performance',
          'queueMicrotask',
          'setImmediate',
          'clearImmediate',
          'setInterval',
          'clearInterval',
          'setTimeout',
          'clearTimeout',
        ],
      });
      await prisma.staffProfile.create({
        data: {
          id: staff.staffId,
          authUserId: randomUUID(),
          displayName: 'Fictional Claim Staff',
          role: StaffRole.STORE_STAFF,
          isActive: true,
        },
      });
    });

    afterEach(async () => {
      jest.restoreAllMocks();
      jest.useRealTimers();
      await prisma.outboxDeliveryAttempt.deleteMany({
        where: { event: { claim: { purchaseRecordId: { in: purchaseIds } } } },
      });
      await prisma.outboxEvent.deleteMany({
        where: { claim: { purchaseRecordId: { in: purchaseIds } } },
      });
      await prisma.claimHistory.deleteMany({
        where: { claim: { purchaseRecordId: { in: purchaseIds } } },
      });
      await prisma.claim.deleteMany({
        where: { purchaseRecordId: { in: purchaseIds } },
      });
      await prisma.staffProfile.deleteMany({ where: { id: staff.staffId } });
    });

    function input(type: ClaimType = ClaimType.WARRANTY) {
      return {
        purchaseRecordId: purchaseIds[0],
        type,
        description: 'Fictional power failure.',
      };
    }

    async function expectNoClaim() {
      expect(
        await prisma.claim.count({
          where: { purchaseRecordId: { in: purchaseIds } },
        }),
      ).toBe(0);
      expect(
        await prisma.claimHistory.count({ where: { actorId: staff.staffId } }),
      ).toBe(0);
      expect(
        await prisma.outboxEvent.count({
          where: { claim: { purchaseRecordId: { in: purchaseIds } } },
        }),
      ).toBe(0);
    }

    it.each([ClaimType.RETURN, ClaimType.WARRANTY])(
      'persists an eligible %s and exactly one matching initial history entry',
      async (type) => {
        const created = await service.create(input(type), staff);
        expect(created).toMatchObject({
          purchaseRecordId: purchaseIds[0],
          submittedById: staff.staffId,
          type,
          description: input(type).description,
          status: ClaimStatus.SUBMITTED,
          version: 1,
          assignedAssessorId: null,
          resolvedAt: null,
        });
        const saved = await prisma.claim.findUnique({
          where: { id: created.id },
          include: {
            history: true,
            outboxEvents: { include: { attempts: true } },
          },
        });
        expect(saved?.history).toHaveLength(1);
        expect(saved?.outboxEvents).toHaveLength(1);
        expect(saved?.outboxEvents[0]).toMatchObject({
          claimId: created.id,
          eventType: 'claim.submitted',
          schemaVersion: 1,
          payload: { storeId: storeIds[0] },
          occurredAt: created.createdAt,
          deduplicationKey: `claim.submitted:${created.id}`,
          status: OutboxStatus.PENDING,
          attemptCount: 0,
          deliveredAt: null,
          attempts: [],
        });
        expect(saved?.history[0]).toMatchObject({
          claimId: created.id,
          actorId: staff.staffId,
          claimVersion: 1,
          action: ClaimHistoryAction.CLAIM_SUBMITTED,
          fromStatus: null,
          toStatus: ClaimStatus.SUBMITTED,
          changes: {
            purchaseRecordId: purchaseIds[0],
            type,
            description: input(type).description,
            policyVersion: 'v1',
            evaluationDate: '2026-12-03',
            purchaseDate: '2026-12-01',
            warrantyMonths: 12,
            returnWindowDays: 14,
          },
        });
      },
    );

    it('allows Admin to submit a purchase from another store without assignments', async () => {
      const created = await service.create(
        { ...input(), purchaseRecordId: purchaseIds[1] },
        {
          ...staff,
          role: StaffRole.ADMIN,
          storeIds: [],
        },
      );
      expect(created.purchaseRecordId).toBe(purchaseIds[1]);
      expect(created.submittedById).toBe(staff.staffId);
      await expect(
        prisma.outboxEvent.findUnique({
          where: { deduplicationKey: `claim.submitted:${created.id}` },
        }),
      ).resolves.toMatchObject({ payload: { storeId: storeIds[1] } });
    });

    it('denies another store purchase without creating a claim or history', async () => {
      await expect(
        service.create({ ...input(), purchaseRecordId: purchaseIds[1] }, staff),
      ).rejects.toMatchObject({ status: 404 });
      await expectNoClaim();
    });

    it('rejects a missing purchase without creating a claim or history', async () => {
      await expect(
        service.create({ ...input(), purchaseRecordId: randomUUID() }, staff),
      ).rejects.toMatchObject({ status: 404 });
      await expectNoClaim();
    });

    it.each([StaffRole.WAREHOUSE_STAFF, StaffRole.SUPPORT_STAFF])(
      'denies %s without creating a claim or history',
      async (role) => {
        await expect(
          service.create(input(), { ...staff, role }),
        ).rejects.toMatchObject({ status: 403 });
        await expectNoClaim();
      },
    );

    it.each([ClaimType.RETURN, ClaimType.WARRANTY])(
      'rejects an expired %s without creating a claim or history',
      async (type) => {
        jest.setSystemTime(new Date('2027-12-02T04:00:00Z'));
        await expect(service.create(input(type), staff)).rejects.toMatchObject({
          status: 422,
        });
        await expectNoClaim();
      },
    );

    it.each([ClaimType.RETURN, ClaimType.WARRANTY])(
      'rejects a future purchase for %s without creating a claim or history',
      async (type) => {
        jest.setSystemTime(new Date('2026-11-30T04:00:00Z'));
        await expect(service.create(input(type), staff)).rejects.toMatchObject({
          status: 422,
        });
        await expectNoClaim();
      },
    );

    it('uses the configured return window and stores the policy snapshot', async () => {
      jest.setSystemTime(new Date('2026-12-31T04:00:00Z'));
      await expect(
        service.create(input(ClaimType.RETURN), staff),
      ).rejects.toMatchObject({ status: 422 });
      await expectNoClaim();
      const configured = new ClaimsService(prisma, 30, new OutboxService());
      const created = await configured.create(input(ClaimType.RETURN), staff);
      const history = await prisma.claimHistory.findMany({
        where: { claimId: created.id },
      });
      expect(history).toHaveLength(1);
      expect(history[0].changes).toMatchObject({
        returnWindowDays: 30,
        evaluationDate: '2026-12-31',
      });
    });

    it('rolls back the claim if the nested history violates its database constraint', async () => {
      // Extensions also intercept writes made through interactive transactions.
      const failingPrisma = prisma.$extends({
        query: {
          claim: {
            create({ args, query }) {
              const history = args.data.history?.create;
              if (!history || Array.isArray(history))
                throw new Error('Expected one nested history entry');
              return query({
                ...args,
                data: {
                  ...args.data,
                  history: { create: { ...history, claimVersion: 0 } },
                },
              });
            },
          },
        },
      });
      const failingService = new ClaimsService(
        failingPrisma as unknown as PrismaService,
        14,
        new OutboxService(),
      );
      await expect(failingService.create(input(), staff)).rejects.toThrow(
        /ClaimHistory_version_positive/,
      );
      await expectNoClaim();
      jest.restoreAllMocks();
      // A normal retry after the failed transaction leaves one complete pair.
      const created = await service.create(input(), staff);
      expect(
        await prisma.claimHistory.count({ where: { claimId: created.id } }),
      ).toBe(1);
    });

    it('rolls back claim and history when the outbox insert violates a database constraint', async () => {
      const failingPrisma = prisma.$extends({
        query: {
          outboxEvent: {
            create({ args, query }) {
              return query({
                ...args,
                data: { ...args.data, schemaVersion: 0 },
              });
            },
          },
        },
      });
      const failingService = new ClaimsService(
        failingPrisma as unknown as PrismaService,
        14,
        new OutboxService(),
      );
      await expect(failingService.create(input(), staff)).rejects.toThrow(
        /OutboxEvent_schemaVersion_positive/,
      );
      await expectNoClaim();
    });

    it('rolls back all three records if enqueue throws after inserting the event', async () => {
      const failure = new Error('Fictional failure after outbox insert');
      const outbox = new OutboxService();
      const enqueue = outbox.enqueueClaimSubmitted.bind(outbox);
      let eventId: string | undefined;
      jest
        .spyOn(outbox, 'enqueueClaimSubmitted')
        .mockImplementationOnce(async (...args) => {
          const event = await enqueue(...args);
          eventId = event.id;
          throw failure;
        });
      const failingService = new ClaimsService(prisma, 14, outbox);
      await expect(failingService.create(input(), staff)).rejects.toBe(failure);
      expect(eventId).toBeDefined();
      await expectNoClaim();
      await expect(
        prisma.outboxEvent.findUnique({ where: { id: eventId! } }),
      ).resolves.toBeNull();
    });

    it('does not leave history behind if the claim write fails', async () => {
      // Deliberately bypass request validation to trigger the real varchar limit.
      await expect(
        service.create({ ...input(), description: 'A'.repeat(2001) }, staff),
      ).rejects.toThrow();
      await expectNoClaim();
    });
  });

  it('returns only the selected purchase fields for an assigned store', async () => {
    await expect(
      service.findPurchaseForSubmission(purchaseIds[0], staff),
    ).resolves.toEqual({
      id: purchaseIds[0],
      storeId: storeIds[0],
      purchasedOn,
      warrantyMonths: 12,
    });
  });

  it('returns the same 404 for a cross-store purchase and a nonexistent purchase', async () => {
    for (const purchaseId of [purchaseIds[1], randomUUID()]) {
      await expect(
        service.findPurchaseForSubmission(purchaseId, staff),
      ).rejects.toMatchObject({
        status: 404,
        response: {
          statusCode: 404,
          error: 'Not Found',
          message: 'Purchase not found',
        },
      });
    }
  });

  it('allows all currently assigned stores', async () => {
    await expect(
      service.findPurchaseForSubmission(purchaseIds[1], { ...staff, storeIds }),
    ).resolves.toMatchObject({ id: purchaseIds[1], storeId: storeIds[1] });
  });

  it('returns 404 for staff without assignments', async () => {
    await expect(
      service.findPurchaseForSubmission(purchaseIds[0], {
        ...staff,
        storeIds: [],
      }),
    ).rejects.toMatchObject({ status: 404, message: 'Purchase not found' });
  });

  it('lets Admin find the exact requested purchase across stores without assignments', async () => {
    const admin = { ...staff, role: StaffRole.ADMIN, storeIds: [] };
    await expect(
      service.findPurchaseForSubmission(purchaseIds[0], admin),
    ).resolves.toMatchObject({ id: purchaseIds[0], storeId: storeIds[0] });
    await expect(
      service.findPurchaseForSubmission(purchaseIds[1], admin),
    ).resolves.toMatchObject({ id: purchaseIds[1], storeId: storeIds[1] });
    // Existing unrelated purchases must not turn a missing-ID lookup into success.
    await expect(
      service.findPurchaseForSubmission(randomUUID(), admin),
    ).rejects.toMatchObject({ status: 404, message: 'Purchase not found' });
  });

  it.each([StaffRole.WAREHOUSE_STAFF, StaffRole.SUPPORT_STAFF])(
    'denies %s even for an assigned store',
    async (role) => {
      await expect(
        service.findPurchaseForSubmission(purchaseIds[0], { ...staff, role }),
      ).rejects.toBeInstanceOf(ForbiddenException);
    },
  );

  it('honours changed resolved access without changing the stored purchase', async () => {
    await expect(
      service.findPurchaseForSubmission(purchaseIds[0], staff),
    ).resolves.toMatchObject({ id: purchaseIds[0] });
    await expect(
      service.findPurchaseForSubmission(purchaseIds[0], {
        ...staff,
        storeIds: [storeIds[1]],
      }),
    ).rejects.toMatchObject({ status: 404, message: 'Purchase not found' });
    expect(
      await prisma.purchaseRecord.findUnique({ where: { id: purchaseIds[0] } }),
    ).toMatchObject({ storeId: storeIds[0], purchasedOn, warrantyMonths: 12 });
  });
});

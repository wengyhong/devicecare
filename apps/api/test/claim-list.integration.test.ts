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
import type { RecordDecisionInput } from '../src/claims/record-decision.schema.js';
import { ClaimsService } from '../src/claims/claims.service.js';
import { OutboxService } from '../src/automation/outbox.service.js';
import { NotificationPreviewService } from '../src/automation/notification-preview.service.js';
import { jest } from '@jest/globals';
import { PrismaService } from '../src/database/prisma.service.js';
import {
  ClaimHistoryAction,
  ClaimStatus,
  ClaimType,
  DecisionOutcome,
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
    service = new ClaimsService(prisma, 14, new OutboxService());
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
    await prisma.decision.deleteMany({ where: { claimId: { in: claimIds } } });
    await prisma.assessment.deleteMany({
      where: { claimId: { in: claimIds } },
    });
    await prisma.notificationPreview.deleteMany({
      where: { event: { claimId: { in: claimIds } } },
    });
    await prisma.outboxEvent.deleteMany({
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

  describe('Decision transactions', () => {
    const rejectionReason = 'Fictional policy excludes accidental damage.';
    function request(outcome: DecisionOutcome): RecordDecisionInput {
      return outcome === DecisionOutcome.REJECTION
        ? { expectedVersion: 3, outcome, rejectionReason }
        : { expectedVersion: 3, outcome };
    }
    beforeEach(async () => {
      await prisma.claimHistory.create({
        data: {
          claimId: claimIds[2],
          actorId: staffIds[0],
          claimVersion: 1,
          action: ClaimHistoryAction.CLAIM_SUBMITTED,
          fromStatus: null,
          toStatus: ClaimStatus.SUBMITTED,
          changes: {},
        },
      });
      await service.beginAssessment(
        claimIds[2],
        { expectedVersion: 1 },
        access(2, []),
      );
      await service.completeAssessment(
        claimIds[2],
        {
          expectedVersion: 2,
          findings: 'Fictional findings for decision review.',
        },
        access(2, []),
      );
    });

    describe('Action completion transactions', () => {
      const completionDetails =
        'Fictional work completed.\nDevice tested successfully.';
      const input = { expectedVersion: 4, completionDetails };

      async function decide(
        outcome = DecisionOutcome.REPAIR as DecisionOutcome,
      ) {
        return service.recordDecision(
          claimIds[2],
          request(outcome),
          access(4, []),
        );
      }

      for (const index of [2, 4]) {
        it.each([DecisionOutcome.REPAIR, DecisionOutcome.REPLACEMENT])(
          `resolves %s as profile ${index} with persisted completion history`,
          async (outcome) => {
            const decision = await decide(outcome);
            const before = Date.now();
            const result = await service.completeAction(
              claimIds[2],
              input,
              access(index, []),
            );
            const after = Date.now();
            const saved = await prisma.claim.findUniqueOrThrow({
              where: { id: claimIds[2] },
            });
            expect(result).toEqual({
              id: claimIds[2],
              status: ClaimStatus.RESOLVED,
              version: 5,
              resolvedAt: saved.resolvedAt,
            });
            expect(saved.resolvedAt!.getTime()).toBeGreaterThanOrEqual(before);
            expect(saved.resolvedAt!.getTime()).toBeLessThanOrEqual(after);
            const history = await service.findHistory(
              claimIds[2],
              access(4, []),
            );
            for (const viewer of [0, 1, 2, 4]) {
              const details = await service.findDetails(
                claimIds[2],
                access(viewer, [storeIds[1]]),
              );
              expect(details.history).toEqual([
                {
                  changes: {
                    decisionId: decision.decision.id,
                    outcome,
                    completionDetails,
                    resolvedAt: saved.resolvedAt!.toISOString(),
                  },
                  createdAt: history[0]!.createdAt,
                  actor: {
                    id: staffIds[index],
                    displayName: 'Fictional List Staff',
                  },
                },
              ]);
            }
            for (const viewer of [0, 1]) {
              await expect(
                service.findDetails(claimIds[2], access(viewer, [storeIds[0]])),
              ).rejects.toMatchObject({ status: 404 });
            }
            expect(history.map((event) => event.claimVersion)).toEqual([
              5, 4, 3, 2, 1,
            ]);
            expect(history[0]).toMatchObject({
              action: ClaimHistoryAction.ACTION_COMPLETED,
              fromStatus: ClaimStatus.ACTION_IN_PROGRESS,
              toStatus: ClaimStatus.RESOLVED,
              actor: { id: staffIds[index] },
              changes: {
                decisionId: decision.decision.id,
                outcome,
                completionDetails,
                resolvedAt: saved.resolvedAt!.toISOString(),
              },
            });
            expect(
              await prisma.decision.findUniqueOrThrow({
                where: { claimId: claimIds[2] },
              }),
            ).toEqual(decision.decision);
            await expect(
              service.completeAction(
                claimIds[2],
                { ...input, expectedVersion: 5 },
                access(index, []),
              ),
            ).rejects.toMatchObject({ status: 409 });
            expect(
              await prisma.claimHistory.count({
                where: { claimId: claimIds[2] },
              }),
            ).toBe(5);
          },
        );
      }

      it.each([0, 1, 3])(
        'denies unauthorised profile %s without changing the claim',
        async (index) => {
          await decide();
          await expect(
            service.completeAction(claimIds[2], input, access(index, storeIds)),
          ).rejects.toMatchObject({ status: index === 3 ? 404 : 403 });
          expect(
            await prisma.claim.findUniqueOrThrow({
              where: { id: claimIds[2] },
            }),
          ).toMatchObject({
            status: ClaimStatus.ACTION_IN_PROGRESS,
            version: 4,
            resolvedAt: null,
          });
          expect(
            await prisma.claimHistory.count({
              where: { claimId: claimIds[2] },
            }),
          ).toBe(4);
        },
      );

      it('rejects a stale version without changing the claim or history', async () => {
        await decide();
        await expect(
          service.completeAction(
            claimIds[2],
            { ...input, expectedVersion: 3 },
            access(4, []),
          ),
        ).rejects.toMatchObject({ status: 409 });
        expect(
          await prisma.claim.findUniqueOrThrow({ where: { id: claimIds[2] } }),
        ).toMatchObject({ version: 4, resolvedAt: null });
        expect(
          await prisma.claimHistory.count({ where: { claimId: claimIds[2] } }),
        ).toBe(4);
      });

      it('does not complete an already resolved rejection', async () => {
        const rejected = await decide(DecisionOutcome.REJECTION);
        await expect(
          service.completeAction(claimIds[2], input, access(4, [])),
        ).rejects.toMatchObject({ status: 409 });
        expect(
          await prisma.claim.findUniqueOrThrow({ where: { id: claimIds[2] } }),
        ).toMatchObject({
          status: ClaimStatus.RESOLVED,
          version: 4,
          resolvedAt: rejected.resolvedAt,
        });
        expect(
          await prisma.claimHistory.count({ where: { claimId: claimIds[2] } }),
        ).toBe(4);
      });

      it.each([DecisionOutcome.REPAIR, DecisionOutcome.REPLACEMENT])(
        'rolls back %s resolution when history insertion fails',
        async (outcome) => {
          await decide(outcome);
          await prisma.claimHistory.create({
            data: {
              claimId: claimIds[2],
              actorId: staffIds[4],
              claimVersion: 5,
              action: ClaimHistoryAction.ACTION_COMPLETED,
              fromStatus: ClaimStatus.ACTION_IN_PROGRESS,
              toStatus: ClaimStatus.RESOLVED,
              changes: {
                fixture:
                  'Reserved version to force a unique constraint failure',
              },
            },
          });
          await expect(
            service.completeAction(claimIds[2], input, access(4, [])),
          ).rejects.toMatchObject({ code: 'P2002' });
          expect(
            await prisma.claim.findUniqueOrThrow({
              where: { id: claimIds[2] },
            }),
          ).toMatchObject({
            status: ClaimStatus.ACTION_IN_PROGRESS,
            version: 4,
            resolvedAt: null,
          });
          expect(
            await prisma.claimHistory.count({
              where: { claimId: claimIds[2] },
            }),
          ).toBe(5);
          await prisma.claimHistory.deleteMany({
            where: { claimId: claimIds[2], claimVersion: 5 },
          });
          await expect(
            service.completeAction(claimIds[2], input, access(4, [])),
          ).resolves.toMatchObject({
            version: 5,
            status: ClaimStatus.RESOLVED,
          });
        },
      );

      it('allows only one competing completion to commit', async () => {
        await decide();
        const results = await Promise.allSettled([
          service.completeAction(claimIds[2], input, access(2, [])),
          service.completeAction(
            claimIds[2],
            { ...input, completionDetails: 'Fictional admin completion.' },
            access(4, []),
          ),
        ]);
        expect(
          results.filter((result) => result.status === 'fulfilled'),
        ).toHaveLength(1);
        const failure = results.find((result) => result.status === 'rejected');
        expect(failure).toMatchObject({
          status: 'rejected',
          reason: { status: 409 },
        });
        expect(
          await prisma.claim.findUniqueOrThrow({ where: { id: claimIds[2] } }),
        ).toMatchObject({
          status: ClaimStatus.RESOLVED,
          version: 5,
          resolvedAt: expect.any(Date),
        });
        const events = await prisma.claimHistory.findMany({
          where: {
            claimId: claimIds[2],
            action: ClaimHistoryAction.ACTION_COMPLETED,
          },
        });
        expect(events).toHaveLength(1);
        expect(events[0]!.changes).toMatchObject({
          completionDetails:
            events[0]!.actorId === staffIds[2]
              ? completionDetails
              : 'Fictional admin completion.',
        });
      });
    });

    it.each([
      DecisionOutcome.REPAIR,
      DecisionOutcome.REPLACEMENT,
      DecisionOutcome.REJECTION,
    ])(
      'persists %s with the correct status, resolution and audit references',
      async (outcome) => {
        const before = Date.now();
        const result = await service.recordDecision(
          claimIds[2],
          request(outcome),
          access(4, []),
        );
        const after = Date.now();
        const saved = await prisma.claim.findUniqueOrThrow({
          where: { id: claimIds[2] },
        });
        const decision = await prisma.decision.findUniqueOrThrow({
          where: { claimId: claimIds[2] },
        });
        const events = await prisma.outboxEvent.findMany({
          where: { claimId: claimIds[2], eventType: 'decision.recorded' },
        });
        expect(events).toHaveLength(1);
        expect(events[0]).toMatchObject({
          status: 'PENDING',
          attemptCount: 0,
          schemaVersion: 1,
          occurredAt: decision.createdAt,
          deduplicationKey: `decision.recorded:${decision.id}`,
          payload: { storeId: storeIds[1], decisionId: decision.id, outcome },
        });
        const previews = new NotificationPreviewService(prisma);
        const [first, again] = await Promise.all([
          previews.prepareStaffEmail(events[0]!.id),
          previews.prepareStaffEmail(events[0]!.id),
        ]);
        expect(again).toEqual(first);
        expect(first.email).toMatchObject({
          audience: 'support',
          claimPath: `/claims/${claimIds[2]}`,
        });
        expect(first.email.text).toContain(`Recorded outcome: ${outcome}`);
        expect(first.email.text).not.toContain('Fictional policy excludes');
        expect(await previews.processDecisionRecorded(events[0]!.id)).toEqual(
          first.confirmation,
        );
        expect(
          await prisma.notificationPreview.count({
            where: { eventId: events[0]!.id },
          }),
        ).toBe(1);
        const isRejection = outcome === DecisionOutcome.REJECTION;
        for (const index of [0, 1, 2, 4]) {
          const details = await service.findDetails(
            claimIds[2],
            access(index, [storeIds[1]]),
          );
          expect(details.decision).toEqual({
            id: decision.id,
            outcome,
            rejectionReason: decision.rejectionReason,
            createdAt: decision.createdAt,
            decidedBy: { id: staffIds[4], displayName: 'Fictional List Staff' },
          });
        }
        for (const index of [0, 1]) {
          await expect(
            service.findDetails(claimIds[2], access(index, [storeIds[0]])),
          ).rejects.toMatchObject({ status: 404 });
        }
        expect(result).toEqual({
          id: saved.id,
          status: saved.status,
          version: saved.version,
          resolvedAt: saved.resolvedAt,
          decision,
        });
        expect(saved).toMatchObject({
          version: 4,
          status: isRejection
            ? ClaimStatus.RESOLVED
            : ClaimStatus.ACTION_IN_PROGRESS,
        });
        expect(decision).toMatchObject({
          claimId: claimIds[2],
          decidedById: staffIds[4],
          outcome,
          rejectionReason: isRejection ? rejectionReason : null,
        });
        if (isRejection) {
          expect(saved.resolvedAt).toBeInstanceOf(Date);
          expect(saved.resolvedAt!.getTime()).toBeGreaterThanOrEqual(before);
          expect(saved.resolvedAt!.getTime()).toBeLessThanOrEqual(after);
        } else expect(saved.resolvedAt).toBeNull();
        expect(
          await prisma.assessment.count({ where: { claimId: claimIds[2] } }),
        ).toBe(1);
        const history = await service.findHistory(claimIds[2], access(4, []));
        expect(history.map((entry) => entry.claimVersion)).toEqual([
          4, 3, 2, 1,
        ]);
        expect(history[0]).toMatchObject({
          action: ClaimHistoryAction.DECISION_RECORDED,
          fromStatus: ClaimStatus.DECISION_PENDING,
          toStatus: saved.status,
          actor: { id: staffIds[4] },
          changes: {
            decisionId: decision.id,
            outcome: decision.outcome,
            rejectionReason: decision.rejectionReason,
            resolvedAt: saved.resolvedAt?.toISOString() ?? null,
          },
        });
      },
    );

    it('rolls back decision, history and claim when outbox insertion fails', async () => {
      const before = await prisma.claim.findUniqueOrThrow({
        where: { id: claimIds[2] },
      });
      const outbox = new OutboxService();
      const original = outbox.enqueueDecisionRecorded.bind(outbox);
      const failure = new Error('Fictional failure after event insertion');
      jest
        .spyOn(outbox, 'enqueueDecisionRecorded')
        .mockImplementation(async (...args) => {
          await original(...args);
          throw failure;
        });
      const failing = new ClaimsService(prisma, 14, outbox);
      await expect(
        failing.recordDecision(
          claimIds[2],
          request(DecisionOutcome.REPAIR),
          access(4, []),
        ),
      ).rejects.toBe(failure);
      expect(
        await prisma.claim.findUniqueOrThrow({ where: { id: claimIds[2] } }),
      ).toEqual(before);
      expect(
        await prisma.decision.count({ where: { claimId: claimIds[2] } }),
      ).toBe(0);
      expect(
        await prisma.claimHistory.count({ where: { claimId: claimIds[2] } }),
      ).toBe(3);
      expect(
        await prisma.outboxEvent.count({ where: { claimId: claimIds[2] } }),
      ).toBe(0);
    });

    it('requires a real completed assessment even if the claim status is Decision Pending', async () => {
      await expect(
        service.recordDecision(
          claimIds[3],
          { expectedVersion: 1, outcome: DecisionOutcome.REPAIR },
          access(4, []),
        ),
      ).rejects.toMatchObject({
        status: 409,
        message:
          'A completed assessment is required before recording a decision',
      });
      expect(
        await prisma.decision.count({ where: { claimId: claimIds[3] } }),
      ).toBe(0);
      expect(
        (await prisma.claim.findUniqueOrThrow({ where: { id: claimIds[3] } }))
          .version,
      ).toBe(1);
    });

    it('rejects an existing decision even if the claim still has a pending status', async () => {
      const existing = await prisma.decision.create({
        data: {
          claimId: claimIds[2],
          decidedById: staffIds[4],
          outcome: DecisionOutcome.REPAIR,
        },
      });
      await expect(
        service.recordDecision(
          claimIds[2],
          request(DecisionOutcome.REJECTION),
          access(4, []),
        ),
      ).rejects.toMatchObject({
        status: 409,
        message: 'A decision has already been recorded',
      });
      expect(
        await prisma.decision.findUniqueOrThrow({
          where: { claimId: claimIds[2] },
        }),
      ).toEqual(existing);
      expect(
        (await prisma.claim.findUniqueOrThrow({ where: { id: claimIds[2] } }))
          .version,
      ).toBe(3);
      expect(
        await prisma.claimHistory.count({ where: { claimId: claimIds[2] } }),
      ).toBe(3);
    });

    it('rejects a stale expected version without saving a decision', async () => {
      await expect(
        service.recordDecision(
          claimIds[2],
          { expectedVersion: 2, outcome: DecisionOutcome.REPAIR },
          access(4, []),
        ),
      ).rejects.toMatchObject({ status: 409 });
      expect(
        await prisma.decision.count({ where: { claimId: claimIds[2] } }),
      ).toBe(0);
      expect(
        await prisma.claimHistory.count({ where: { claimId: claimIds[2] } }),
      ).toBe(3);
    });

    it('returns 404 for a missing claim without saving a decision', async () => {
      const id = randomUUID();
      await expect(
        service.recordDecision(
          id,
          request(DecisionOutcome.REPAIR),
          access(4, []),
        ),
      ).rejects.toMatchObject({ status: 404 });
      expect(await prisma.decision.count({ where: { claimId: id } })).toBe(0);
    });

    it('rejects a later decision request without revising the first outcome or resolution', async () => {
      await service.recordDecision(
        claimIds[2],
        request(DecisionOutcome.REPAIR),
        access(4, []),
      );
      const before = await prisma.claim.findUniqueOrThrow({
        where: { id: claimIds[2] },
      });
      const decision = await prisma.decision.findUniqueOrThrow({
        where: { claimId: claimIds[2] },
      });
      await expect(
        service.recordDecision(
          claimIds[2],
          { ...request(DecisionOutcome.REJECTION), expectedVersion: 4 },
          access(4, []),
        ),
      ).rejects.toMatchObject({ status: 409 });
      expect(
        await prisma.claim.findUniqueOrThrow({ where: { id: claimIds[2] } }),
      ).toEqual(before);
      expect(
        await prisma.decision.findUniqueOrThrow({
          where: { claimId: claimIds[2] },
        }),
      ).toEqual(decision);
      expect(
        await prisma.claimHistory.count({ where: { claimId: claimIds[2] } }),
      ).toBe(4);
    });

    it('rolls back status, version and resolution when decision insertion fails', async () => {
      const before = await prisma.claim.findUniqueOrThrow({
        where: { id: claimIds[2] },
      });
      // A nonexistent deciding actor forces the second write's FK to fail.
      await expect(
        service.recordDecision(
          claimIds[2],
          request(DecisionOutcome.REJECTION),
          { ...access(4, []), staffId: randomUUID() },
        ),
      ).rejects.toMatchObject({ code: 'P2003' });
      expect(
        await prisma.claim.findUniqueOrThrow({ where: { id: claimIds[2] } }),
      ).toEqual(before);
      expect(
        await prisma.decision.count({ where: { claimId: claimIds[2] } }),
      ).toBe(0);
      expect(
        await prisma.claimHistory.count({ where: { claimId: claimIds[2] } }),
      ).toBe(3);
    });

    it.each([DecisionOutcome.REPAIR, DecisionOutcome.REJECTION])(
      'rolls back the claim and %s decision when history insertion fails',
      async (outcome) => {
        // Deliberately reserve the next audit version to force the third write to fail.
        await prisma.claimHistory.create({
          data: {
            claimId: claimIds[2],
            actorId: staffIds[4],
            claimVersion: 4,
            action: ClaimHistoryAction.DECISION_RECORDED,
            fromStatus: ClaimStatus.DECISION_PENDING,
            toStatus:
              outcome === DecisionOutcome.REJECTION
                ? ClaimStatus.RESOLVED
                : ClaimStatus.ACTION_IN_PROGRESS,
            changes: {},
          },
        });
        const before = await prisma.claim.findUniqueOrThrow({
          where: { id: claimIds[2] },
        });
        await expect(
          service.recordDecision(claimIds[2], request(outcome), access(4, [])),
        ).rejects.toMatchObject({ code: 'P2002' });
        expect(
          await prisma.claim.findUniqueOrThrow({ where: { id: claimIds[2] } }),
        ).toEqual(before);
        expect(
          await prisma.decision.count({ where: { claimId: claimIds[2] } }),
        ).toBe(0);
        expect(
          await prisma.claimHistory.count({ where: { claimId: claimIds[2] } }),
        ).toBe(4);
      },
    );

    it('accepts only one competing final decision and audits the winning outcome', async () => {
      const results = await Promise.allSettled([
        service.recordDecision(
          claimIds[2],
          request(DecisionOutcome.REPAIR),
          access(4, []),
        ),
        service.recordDecision(
          claimIds[2],
          request(DecisionOutcome.REJECTION),
          access(4, []),
        ),
      ]);
      expect(
        results.filter((result) => result.status === 'fulfilled'),
      ).toHaveLength(1);
      expect(
        results.find((result) => result.status === 'rejected')?.reason,
      ).toMatchObject({ status: 409 });
      expect(
        await prisma.decision.count({ where: { claimId: claimIds[2] } }),
      ).toBe(1);
      const decision = await prisma.decision.findUniqueOrThrow({
        where: { claimId: claimIds[2] },
      });
      const saved = await prisma.claim.findUniqueOrThrow({
        where: { id: claimIds[2] },
      });
      expect(saved).toMatchObject({
        version: 4,
        status:
          decision.outcome === DecisionOutcome.REJECTION
            ? ClaimStatus.RESOLVED
            : ClaimStatus.ACTION_IN_PROGRESS,
      });
      expect(saved.resolvedAt === null).toBe(
        decision.outcome !== DecisionOutcome.REJECTION,
      );
      const decisionEvents = await prisma.outboxEvent.findMany({
        where: { claimId: claimIds[2], eventType: 'decision.recorded' },
      });
      expect(decisionEvents).toHaveLength(1);
      expect(decisionEvents[0]).toMatchObject({
        deduplicationKey: `decision.recorded:${decision.id}`,
        payload: {
          storeId: storeIds[1],
          decisionId: decision.id,
          outcome: decision.outcome,
        },
      });
      const history = await service.findHistory(claimIds[2], access(4, []));
      expect(history).toHaveLength(4);
      expect(history[0].changes).toEqual({
        decisionId: decision.id,
        outcome: decision.outcome,
        rejectionReason: decision.rejectionReason,
        resolvedAt: saved.resolvedAt?.toISOString() ?? null,
      });
    });
  });

  describe('Assessment completion transactions', () => {
    const findings =
      'Fictional device does not power on.\nCharging port is damaged.';
    beforeEach(async () => {
      await prisma.claim.update({
        where: { id: claimIds[1] },
        data: { version: 2 },
      });
      await prisma.claimHistory.createMany({
        data: [
          {
            claimId: claimIds[1],
            actorId: staffIds[0],
            claimVersion: 1,
            action: ClaimHistoryAction.CLAIM_SUBMITTED,
            fromStatus: null,
            toStatus: ClaimStatus.SUBMITTED,
            changes: {},
          },
          {
            claimId: claimIds[1],
            actorId: staffIds[2],
            claimVersion: 2,
            action: ClaimHistoryAction.ASSESSMENT_STARTED,
            fromStatus: ClaimStatus.SUBMITTED,
            toStatus: ClaimStatus.ASSESSMENT,
            changes: { assignedAssessorId: staffIds[2] },
          },
        ],
      });
    });

    it('saves one assessment, moves to Decision Pending and records matching findings in history', async () => {
      const result = await service.completeAssessment(
        claimIds[1],
        { expectedVersion: 2, findings },
        access(2, []),
      );
      expect(result).toMatchObject({
        id: claimIds[1],
        status: ClaimStatus.DECISION_PENDING,
        version: 3,
        assignedAssessorId: staffIds[2],
      });
      expect(
        await prisma.claim.findUniqueOrThrow({ where: { id: claimIds[1] } }),
      ).toMatchObject({ status: result.status, version: result.version });
      const assessment = await prisma.assessment.findUniqueOrThrow({
        where: { claimId: claimIds[1] },
      });
      expect(result.assessment).toEqual(assessment);
      expect(assessment).toMatchObject({
        claimId: claimIds[1],
        assessorId: staffIds[2],
        findings,
      });
      const history = await service.findHistory(claimIds[1], access(2, []));
      expect(history.map((entry) => entry.claimVersion)).toEqual([3, 2, 1]);
      expect(history[0]).toMatchObject({
        action: ClaimHistoryAction.ASSESSMENT_COMPLETED,
        fromStatus: ClaimStatus.ASSESSMENT,
        toStatus: ClaimStatus.DECISION_PENDING,
        actor: { id: staffIds[2] },
        changes: { assessmentId: assessment.id, findings: assessment.findings },
      });
    });

    it.each(['unassigned', 'another assessor', 'missing'])(
      'rejects an %s claim without saving findings',
      async (scenario) => {
        const targetId =
          scenario === 'unassigned'
            ? claimIds[0]
            : scenario === 'missing'
              ? randomUUID()
              : claimIds[1];
        const caller =
          scenario === 'another assessor'
            ? access(3, storeIds)
            : access(2, storeIds);
        await expect(
          service.completeAssessment(
            targetId,
            { expectedVersion: 2, findings },
            caller,
          ),
        ).rejects.toMatchObject({ status: 404 });
        expect(
          await prisma.assessment.count({
            where: { claimId: { in: claimIds } },
          }),
        ).toBe(0);
        expect(
          await prisma.claim.findUniqueOrThrow({ where: { id: claimIds[1] } }),
        ).toMatchObject({ status: ClaimStatus.ASSESSMENT, version: 2 });
        expect(
          await prisma.claimHistory.count({ where: { claimId: claimIds[1] } }),
        ).toBe(2);
      },
    );

    it.each([0, 1, 2, 4])(
      'returns the saved assessment through the existing claim scope for permitted profile %s',
      async (index) => {
        const completed = await service.completeAssessment(
          claimIds[1],
          { expectedVersion: 2, findings },
          access(2, []),
        );
        const details = await service.findDetails(claimIds[1], access(index));
        expect(details.assessment).toEqual({
          id: completed.assessment.id,
          assessorId: staffIds[2],
          findings,
          createdAt: completed.assessment.createdAt,
          assessor: { id: staffIds[2], displayName: 'Fictional List Staff' },
        });
      },
    );

    it.each([0, 1])(
      'denies cross-store reads of completed assessment for profile %s',
      async (index) => {
        await service.completeAssessment(
          claimIds[1],
          { expectedVersion: 2, findings },
          access(2, []),
        );
        await expect(
          service.findDetails(claimIds[1], access(index, [storeIds[1]])),
        ).rejects.toMatchObject({ status: 404 });
      },
    );

    it('retains the recorded assessor when the profile later becomes inactive', async () => {
      await service.completeAssessment(
        claimIds[1],
        { expectedVersion: 2, findings },
        access(2, []),
      );
      await prisma.staffProfile.update({
        where: { id: staffIds[2] },
        data: { isActive: false },
      });
      const details = await service.findDetails(claimIds[1], access(4, []));
      expect(details.assessment?.assessor).toEqual({
        id: staffIds[2],
        displayName: 'Fictional List Staff',
      });
    });

    it('rejects a stale version without inserting an assessment', async () => {
      await expect(
        service.completeAssessment(
          claimIds[1],
          { expectedVersion: 1, findings },
          access(2, []),
        ),
      ).rejects.toMatchObject({ status: 409 });
      expect(
        await prisma.assessment.count({ where: { claimId: claimIds[1] } }),
      ).toBe(0);
      expect(
        await prisma.claimHistory.count({ where: { claimId: claimIds[1] } }),
      ).toBe(2);
    });

    it('rejects a second completion without changing the saved findings or version', async () => {
      await service.completeAssessment(
        claimIds[1],
        { expectedVersion: 2, findings },
        access(2, []),
      );
      await expect(
        service.completeAssessment(
          claimIds[1],
          { expectedVersion: 3, findings: 'Replacement fictional findings' },
          access(2, []),
        ),
      ).rejects.toMatchObject({ status: 409 });
      expect(
        await prisma.assessment.findMany({ where: { claimId: claimIds[1] } }),
      ).toEqual([expect.objectContaining({ findings })]);
      expect(
        (await prisma.claim.findUniqueOrThrow({ where: { id: claimIds[1] } }))
          .version,
      ).toBe(3);
      expect(
        await prisma.claimHistory.count({ where: { claimId: claimIds[1] } }),
      ).toBe(3);
    });

    it('rolls back the claim update when assessment insertion fails', async () => {
      // Reserve the unique claim assessment as deliberate fault injection.
      const existing = await prisma.assessment.create({
        data: {
          claimId: claimIds[1],
          assessorId: staffIds[2],
          findings: 'Existing fictional assessment fixture',
        },
      });
      const before = await prisma.claim.findUniqueOrThrow({
        where: { id: claimIds[1] },
      });
      await expect(
        service.completeAssessment(
          claimIds[1],
          { expectedVersion: 2, findings },
          access(2, []),
        ),
      ).rejects.toMatchObject({ code: 'P2002' });
      expect(
        await prisma.claim.findUniqueOrThrow({ where: { id: claimIds[1] } }),
      ).toEqual(before);
      expect(
        await prisma.assessment.findMany({ where: { claimId: claimIds[1] } }),
      ).toEqual([existing]);
      expect(
        await prisma.claimHistory.count({ where: { claimId: claimIds[1] } }),
      ).toBe(2);
    });

    it('rolls back the claim update and assessment insert when history insertion fails', async () => {
      // Reserve the next audit version to force the third write to fail.
      await prisma.claimHistory.create({
        data: {
          claimId: claimIds[1],
          actorId: staffIds[2],
          claimVersion: 3,
          action: ClaimHistoryAction.ASSESSMENT_COMPLETED,
          fromStatus: ClaimStatus.ASSESSMENT,
          toStatus: ClaimStatus.DECISION_PENDING,
          changes: {},
        },
      });
      const before = await prisma.claim.findUniqueOrThrow({
        where: { id: claimIds[1] },
      });
      await expect(
        service.completeAssessment(
          claimIds[1],
          { expectedVersion: 2, findings },
          access(2, []),
        ),
      ).rejects.toMatchObject({ code: 'P2002' });
      expect(
        await prisma.claim.findUniqueOrThrow({ where: { id: claimIds[1] } }),
      ).toEqual(before);
      expect(
        await prisma.assessment.count({ where: { claimId: claimIds[1] } }),
      ).toBe(0);
      expect(
        await prisma.claimHistory.count({ where: { claimId: claimIds[1] } }),
      ).toBe(3);
    });

    it('accepts only one competing completion and retains its findings in the assessment and audit', async () => {
      const competingFindings = [findings, 'A different fictional assessment'];
      const results = await Promise.allSettled(
        competingFindings.map((value) =>
          service.completeAssessment(
            claimIds[1],
            { expectedVersion: 2, findings: value },
            access(2, []),
          ),
        ),
      );
      expect(
        results.filter((result) => result.status === 'fulfilled'),
      ).toHaveLength(1);
      expect(
        results.find((result) => result.status === 'rejected')?.reason,
      ).toMatchObject({ status: 409 });
      const assessment = await prisma.assessment.findUniqueOrThrow({
        where: { claimId: claimIds[1] },
      });
      expect(competingFindings).toContain(assessment.findings);
      expect(
        await prisma.assessment.count({ where: { claimId: claimIds[1] } }),
      ).toBe(1);
      expect(
        await prisma.claim.findUniqueOrThrow({ where: { id: claimIds[1] } }),
      ).toMatchObject({ status: ClaimStatus.DECISION_PENDING, version: 3 });
      const history = await service.findHistory(claimIds[1], access(2, []));
      expect(history).toHaveLength(3);
      expect(history[0].changes).toEqual({
        assessmentId: assessment.id,
        findings: assessment.findings,
      });
    });
  });

  describe('Beginning assessment transactions', () => {
    beforeEach(async () => {
      await prisma.claimHistory.create({
        data: {
          claimId: claimIds[2],
          actorId: staffIds[0],
          claimVersion: 1,
          action: ClaimHistoryAction.CLAIM_SUBMITTED,
          fromStatus: null,
          toStatus: ClaimStatus.SUBMITTED,
          changes: { description: 'Fictional assessment-start fixture' },
        },
      });
    });

    it('changes the assigned claim status and writes matching reference values in history', async () => {
      const result = await service.beginAssessment(
        claimIds[2],
        { expectedVersion: 1 },
        access(2, []),
      );
      expect(result).toEqual({
        id: claimIds[2],
        status: ClaimStatus.ASSESSMENT,
        version: 2,
        assignedAssessorId: staffIds[2],
      });
      expect(
        await prisma.claim.findUniqueOrThrow({ where: { id: claimIds[2] } }),
      ).toMatchObject(result);
      const history = await service.findHistory(claimIds[2], access(2, []));
      expect(history.map((entry) => entry.claimVersion)).toEqual([2, 1]);
      expect(history[0]).toMatchObject({
        action: ClaimHistoryAction.ASSESSMENT_STARTED,
        fromStatus: ClaimStatus.SUBMITTED,
        toStatus: ClaimStatus.ASSESSMENT,
        actor: { id: staffIds[2] },
        changes: { assignedAssessorId: staffIds[2] },
      });
    });

    it.each(['unassigned', 'another assessor', 'missing'])(
      'returns 404 for an %s claim without writing',
      async (scenario) => {
        const targetId =
          scenario === 'unassigned'
            ? claimIds[0]
            : scenario === 'missing'
              ? randomUUID()
              : claimIds[2];
        const caller =
          scenario === 'another assessor'
            ? access(3, storeIds)
            : access(2, storeIds);
        await expect(
          service.beginAssessment(targetId, { expectedVersion: 1 }, caller),
        ).rejects.toMatchObject({ status: 404 });
        expect(
          await prisma.claim.findUniqueOrThrow({ where: { id: claimIds[2] } }),
        ).toMatchObject({ status: ClaimStatus.SUBMITTED, version: 1 });
        expect(
          await prisma.claimHistory.count({ where: { claimId: claimIds[2] } }),
        ).toBe(1);
      },
    );

    it('rejects a repeated start with the new version and leaves one start event', async () => {
      await service.beginAssessment(
        claimIds[2],
        { expectedVersion: 1 },
        access(2, []),
      );
      await expect(
        service.beginAssessment(
          claimIds[2],
          { expectedVersion: 2 },
          access(2, []),
        ),
      ).rejects.toMatchObject({ status: 409 });
      expect(
        await prisma.claimHistory.count({ where: { claimId: claimIds[2] } }),
      ).toBe(2);
      expect(
        (await prisma.claim.findUniqueOrThrow({ where: { id: claimIds[2] } }))
          .version,
      ).toBe(2);
    });

    it('rolls back the status and version when inserting history fails', async () => {
      // Deliberate fault injection: reserve the next history version so its
      // unique constraint fails after the claim UPDATE, exercising real rollback.
      await prisma.claimHistory.create({
        data: {
          claimId: claimIds[2],
          actorId: staffIds[2],
          claimVersion: 2,
          action: ClaimHistoryAction.ASSESSMENT_STARTED,
          fromStatus: ClaimStatus.SUBMITTED,
          toStatus: ClaimStatus.ASSESSMENT,
          changes: {},
        },
      });
      const before = await prisma.claim.findUniqueOrThrow({
        where: { id: claimIds[2] },
      });
      await expect(
        service.beginAssessment(
          claimIds[2],
          { expectedVersion: 1 },
          access(2, []),
        ),
      ).rejects.toMatchObject({ code: 'P2002' });
      expect(
        await prisma.claim.findUniqueOrThrow({ where: { id: claimIds[2] } }),
      ).toEqual(before);
      expect(
        await prisma.claimHistory.count({ where: { claimId: claimIds[2] } }),
      ).toBe(2);
    });

    it('allows only one of two competing assessment-start requests', async () => {
      const results = await Promise.allSettled([
        service.beginAssessment(
          claimIds[2],
          { expectedVersion: 1 },
          access(2, []),
        ),
        service.beginAssessment(
          claimIds[2],
          { expectedVersion: 1 },
          access(2, []),
        ),
      ]);
      expect(
        results.filter((result) => result.status === 'fulfilled'),
      ).toHaveLength(1);
      const rejected = results.find((result) => result.status === 'rejected');
      expect(rejected?.reason).toMatchObject({ status: 409 });
      expect(
        await prisma.claim.findUniqueOrThrow({ where: { id: claimIds[2] } }),
      ).toMatchObject({
        status: ClaimStatus.ASSESSMENT,
        version: 2,
        assignedAssessorId: staffIds[2],
      });
      expect(
        await prisma.claimHistory.count({ where: { claimId: claimIds[2] } }),
      ).toBe(2);
    });

    it('prevents assessment start and reassignment from both succeeding for the same version', async () => {
      const results = await Promise.allSettled([
        service.beginAssessment(
          claimIds[2],
          { expectedVersion: 1 },
          access(2, []),
        ),
        service.assignAssessor(
          claimIds[2],
          { assessorId: staffIds[3], expectedVersion: 1 },
          access(4, []),
        ),
      ]);
      expect(
        results.filter((result) => result.status === 'fulfilled'),
      ).toHaveLength(1);
      const rejected = results.find((result) => result.status === 'rejected');
      // If reassignment wins before the scoped read, the former assessor gets
      // 404; a request that loses after reading the claim gets a 409 conflict.
      expect([404, 409]).toContain(rejected?.reason.status);
      const saved = await prisma.claim.findUniqueOrThrow({
        where: { id: claimIds[2] },
      });
      expect(saved.version).toBe(2);
      const history = await service.findHistory(claimIds[2], access(4, []));
      expect(history).toHaveLength(2);
      if (saved.status === ClaimStatus.ASSESSMENT) {
        expect(saved.assignedAssessorId).toBe(staffIds[2]);
        expect(history[0].action).toBe(ClaimHistoryAction.ASSESSMENT_STARTED);
      } else {
        expect(saved).toMatchObject({
          status: ClaimStatus.SUBMITTED,
          assignedAssessorId: staffIds[3],
        });
        expect(history[0].action).toBe(ClaimHistoryAction.ASSESSOR_ASSIGNED);
      }
    });
  });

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
          decision: null,
          history: [],
          assessment: null,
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

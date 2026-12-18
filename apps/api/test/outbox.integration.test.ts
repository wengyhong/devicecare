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
import { Prisma } from '../src/generated/prisma/client.js';
import {
  ClaimStatus,
  ClaimType,
  OutboxAttemptStatus,
  OutboxStatus,
  StaffRole,
} from '../src/generated/prisma/enums.js';
import { loadTestDatabaseUrl } from './helpers/test-database.js';
import { OutboxService } from '../src/automation/outbox.service.js';
import { claimSubmittedEventSchema } from '../src/automation/claim-submitted-event.schema.js';
import { NotificationPreviewService } from '../src/automation/notification-preview.service.js';
import { deliveryConfirmationSchema } from '../src/automation/delivery-confirmation.schema.js';
import { OutboxDispatcherService } from '../src/automation/outbox-dispatcher.service.js';
import { N8NWebhookClient } from '../src/automation/n8n-webhook-client.js';
import type { N8nDeliveryResult } from '../src/automation/n8n-delivery-result.js';

describe('Automation outbox database constraints', () => {
  let prisma: PrismaService;
  let storeId: string;
  let deviceId: string;
  let purchaseId: string;
  let staffId: string;
  let claimId: string;
  const startedAt = new Date('2026-12-10T04:00:00.123Z');
  const finishedAt = new Date('2026-12-10T04:00:01.123Z');

  beforeAll(async () => {
    prisma = new PrismaService(loadTestDatabaseUrl());
    await prisma.$connect();
  });

  beforeEach(async () => {
    storeId = randomUUID();
    deviceId = randomUUID();
    purchaseId = randomUUID();
    staffId = randomUUID();
    claimId = randomUUID();
    await prisma.store.create({
      data: {
        id: storeId,
        code: `O-${randomUUID().slice(0, 8)}`,
        name: 'Fictional Outbox Store',
      },
    });
    await prisma.device.create({
      data: {
        id: deviceId,
        serialNumber: `OUTBOX-${deviceId}`,
        brand: 'Fictional Devices',
        modelName: 'Outbox Demo',
      },
    });
    await prisma.purchaseRecord.create({
      data: {
        id: purchaseId,
        deviceId,
        storeId,
        purchasedOn: new Date('2026-01-01T00:00:00Z'),
        warrantyMonths: 12,
      },
    });
    await prisma.staffProfile.create({
      data: {
        id: staffId,
        authUserId: randomUUID(),
        role: StaffRole.STORE_STAFF,
        displayName: 'Fictional Outbox Staff',
      },
    });
    await prisma.claim.create({
      data: {
        id: claimId,
        purchaseRecordId: purchaseId,
        submittedById: staffId,
        type: ClaimType.WARRANTY,
        description: 'Fictional outbox constraint test.',
      },
    });
  });

  afterEach(async () => {
    await prisma.notificationPreview.deleteMany({
      where: { event: { claimId } },
    });
    await prisma.outboxDeliveryAttempt.deleteMany({
      where: { event: { claimId } },
    });
    await prisma.outboxEvent.deleteMany({ where: { claimId } });
    await prisma.claim.deleteMany({ where: { id: claimId } });
    await prisma.purchaseRecord.deleteMany({ where: { id: purchaseId } });
    await prisma.device.deleteMany({ where: { id: deviceId } });
    await prisma.staffProfile.deleteMany({ where: { id: staffId } });
    await prisma.store.deleteMany({ where: { id: storeId } });
  });

  afterAll(async () => {
    await prisma?.$disconnect();
  });

  function eventData(
    overrides: Partial<Prisma.OutboxEventUncheckedCreateInput> = {},
  ): Prisma.OutboxEventUncheckedCreateInput {
    return {
      claimId,
      eventType: 'claim.submitted',
      payload: { storeId },
      deduplicationKey: `fictional-event:${randomUUID()}`,
      occurredAt: startedAt,
      attemptLimit: Math.max(5, overrides.attemptCount ?? 0),
      ...overrides,
    };
  }

  function attemptData(
    eventId: string,
    overrides: Partial<Prisma.OutboxDeliveryAttemptUncheckedCreateInput> = {},
  ): Prisma.OutboxDeliveryAttemptUncheckedCreateInput {
    return {
      eventId,
      attemptNumber: 1,
      leaseToken: randomUUID(),
      startedAt,
      ...overrides,
    };
  }

  describe('Overdue assessment candidate selection', () => {
    const service = new OutboxService();
    const slaHours = 48;
    const cutoff = new Date(startedAt.getTime() - slaHours * 3_600_000);
    const older = new Date(cutoff.getTime() - 1);

    it.each([
      [ClaimStatus.SUBMITTED, -1, true],
      [ClaimStatus.ASSESSMENT, -1, true],
      [ClaimStatus.SUBMITTED, 0, false],
      [ClaimStatus.SUBMITTED, 1, false],
      [ClaimStatus.DECISION_PENDING, -1, false],
    ] as const)(
      'checks %s at cutoff offset %i ms',
      async (status, offset, eligible) => {
        const createdAt = new Date(cutoff.getTime() + offset);
        await prisma.claim.update({
          where: { id: claimId },
          data: { status, createdAt },
        });

        const candidates = await service.findOverdueAssessmentCandidates(
          startedAt,
          slaHours,
          prisma,
        );
        expect(
          candidates.find((candidate) => candidate.id === claimId),
        ).toEqual(
          eligible
            ? { id: claimId, createdAt, purchaseRecord: { storeId } }
            : undefined,
        );
      },
    );

    it('accepts a claim with a submission event and skips it once a follow-up exists', async () => {
      await prisma.claim.update({
        where: { id: claimId },
        data: { createdAt: older },
      });
      await service.enqueueClaimSubmitted(claimId, storeId, older, prisma);
      const candidates = () =>
        service.findOverdueAssessmentCandidates(startedAt, slaHours, prisma);
      expect((await candidates()).map(({ id }) => id)).toContain(claimId);

      await service.enqueueAssessmentOverdue(
        claimId,
        storeId,
        new Date(startedAt.getTime() - 1),
        startedAt,
        prisma,
      );
      expect((await candidates()).map(({ id }) => id)).not.toContain(claimId);
    });

    it('takes the oldest 50 and breaks equal submission times by ID', async () => {
      const ids = Array.from({ length: 52 }, () => randomUUID()).sort();
      const rollback = new Error('Discard batch fixtures');

      await expect(
        prisma.$transaction(async (tx) => {
          await tx.claim.createMany({
            data: ids.map((id, index) => ({
              id,
              purchaseRecordId: purchaseId,
              submittedById: staffId,
              type: ClaimType.WARRANTY,
              description: 'Fictional overdue batch fixture',
              createdAt: index === 51 ? new Date(older.getTime() - 1) : older,
            })),
          });
          const candidates = await service.findOverdueAssessmentCandidates(
            startedAt,
            slaHours,
            tx,
          );
          expect(candidates.map(({ id }) => id)).toEqual([
            ids[51],
            ...ids.slice(0, 49),
          ]);
          throw rollback;
        }),
      ).rejects.toBe(rollback);
    });
  });

  describe('Overdue assessment batch', () => {
    const service = new OutboxService();
    const slaHours = 48;
    const cutoff = new Date(startedAt.getTime() - slaHours * 3_600_000);

    function enqueueBatch() {
      return prisma.$transaction((tx) =>
        service.enqueueOverdueAssessmentBatch(startedAt, slaHours, tx),
      );
    }

    it('queues nothing at the exact deadline', async () => {
      await prisma.claim.update({
        where: { id: claimId },
        data: { createdAt: cutoff },
      });
      await expect(enqueueBatch()).resolves.toBe(0);
      await expect(
        prisma.outboxEvent.count({ where: { claimId } }),
      ).resolves.toBe(0);
    });

    it('counts only new events across concurrent and repeated batches and preserves the deadline', async () => {
      const deadlineAt = new Date(startedAt.getTime() - 1_000);
      const createdAt = new Date(cutoff.getTime() - 1_000);
      await prisma.claim.update({
        where: { id: claimId },
        data: { createdAt },
      });

      const counts = await Promise.all([enqueueBatch(), enqueueBatch()]);
      expect(counts.sort()).toEqual([0, 1]);
      await expect(enqueueBatch()).resolves.toBe(0);
      await expect(
        prisma.outboxEvent.findMany({ where: { claimId } }),
      ).resolves.toEqual([
        expect.objectContaining({
          eventType: 'assessment.overdue',
          occurredAt: startedAt,
          payload: { storeId, deadlineAt: deadlineAt.toISOString() },
        }),
      ]);
    });

    it('rolls back its inserts with the caller transaction', async () => {
      await prisma.claim.update({
        where: { id: claimId },
        data: { createdAt: new Date(cutoff.getTime() - 1) },
      });
      const rollback = new Error('Fictional batch rollback');
      await expect(
        prisma.$transaction(async (tx) => {
          expect(
            await service.enqueueOverdueAssessmentBatch(
              startedAt,
              slaHours,
              tx,
            ),
          ).toBe(1);
          throw rollback;
        }),
      ).rejects.toBe(rollback);
      await expect(
        prisma.outboxEvent.count({ where: { claimId } }),
      ).resolves.toBe(0);
    });
  });

  describe('Overdue assessment enqueue', () => {
    const service = new OutboxService();
    const key = () => `assessment.overdue:${claimId}`;

    it('keeps the first follow-up and allows a separate submission event for the same claim', async () => {
      await prisma.$transaction((tx) =>
        service.enqueueClaimSubmitted(claimId, storeId, startedAt, tx),
      );
      await expect(
        prisma.$transaction((tx) =>
          service.enqueueAssessmentOverdue(
            claimId,
            storeId,
            startedAt,
            finishedAt,
            tx,
          ),
        ),
      ).resolves.toBe(true);
      await expect(
        prisma.$transaction((tx) =>
          service.enqueueAssessmentOverdue(
            claimId,
            storeId,
            startedAt,
            new Date(finishedAt.getTime() + 1000),
            tx,
          ),
        ),
      ).resolves.toBe(false);
      await expect(
        prisma.outboxEvent.findUnique({ where: { deduplicationKey: key() } }),
      ).resolves.toMatchObject({
        claimId,
        eventType: 'assessment.overdue',
        schemaVersion: 1,
        status: OutboxStatus.PENDING,
        attemptCount: 0,
        occurredAt: finishedAt,
        payload: { storeId, deadlineAt: startedAt.toISOString() },
      });
      await expect(
        prisma.outboxEvent.count({ where: { claimId } }),
      ).resolves.toBe(2);
    });

    it('inserts one follow-up across concurrent transactions', async () => {
      const enqueue = () =>
        prisma.$transaction((tx) =>
          service.enqueueAssessmentOverdue(
            claimId,
            storeId,
            startedAt,
            finishedAt,
            tx,
          ),
        );
      const outcomes = await Promise.all([enqueue(), enqueue()]);
      expect(outcomes.filter(Boolean)).toHaveLength(1);
      await expect(
        prisma.outboxEvent.count({ where: { deduplicationKey: key() } }),
      ).resolves.toBe(1);
    });
  });

  describe('Dispatcher claim transaction', () => {
    const configuredClient = new N8NWebhookClient({
      webhookUrl: 'http://localhost:5678/webhook/fictional-claim',
      webhookSecret: 'fictional-outgoing-secret',
    });

    it('leaves a due event unchanged with no attempts when delivery is disabled', async () => {
      const event = await prisma.outboxEvent.create({
        data: eventData({ nextAttemptAt: startedAt }),
      });
      const dispatcher = new OutboxDispatcherService(
        prisma,
        new OutboxService(),
        new N8NWebhookClient(null),
      );
      await expect(dispatcher.claimNextEvent(startedAt)).resolves.toBeNull();
      await expect(
        prisma.outboxEvent.findUnique({ where: { id: event.id } }),
      ).resolves.toEqual(event);
      await expect(
        prisma.outboxDeliveryAttempt.count({ where: { eventId: event.id } }),
      ).resolves.toBe(0);
    });

    it('returns null when there is no pending work', async () => {
      await expect(
        new OutboxDispatcherService(
          prisma,
          new OutboxService(),
          configuredClient,
        ).claimNextEvent(startedAt),
      ).resolves.toBeNull();
    });

    it('returns the event after its ownership and attempt are committed', async () => {
      const event = await prisma.outboxEvent.create({
        data: eventData({ nextAttemptAt: startedAt }),
      });
      const result = await new OutboxDispatcherService(
        prisma,
        new OutboxService(),
        configuredClient,
      ).claimNextEvent(startedAt);
      expect(result).toMatchObject({
        id: event.id,
        status: OutboxStatus.PROCESSING,
        attemptCount: 1,
      });
      await expect(
        prisma.outboxEvent.findUnique({ where: { id: event.id } }),
      ).resolves.toEqual(result);
      await expect(
        prisma.outboxDeliveryAttempt.findMany({ where: { eventId: event.id } }),
      ).resolves.toEqual([
        expect.objectContaining({
          attemptNumber: 1,
          leaseToken: result!.leaseToken,
          status: OutboxAttemptStatus.STARTED,
        }),
      ]);
    });

    it('leaves future events untouched', async () => {
      const event = await prisma.outboxEvent.create({
        data: eventData({ nextAttemptAt: finishedAt }),
      });
      await expect(
        new OutboxDispatcherService(
          prisma,
          new OutboxService(),
          configuredClient,
        ).claimNextEvent(startedAt),
      ).resolves.toBeNull();
      await expect(
        prisma.outboxEvent.findUnique({ where: { id: event.id } }),
      ).resolves.toEqual(event);
    });

    it('allows only one concurrent dispatcher to acquire a single pending event', async () => {
      const event = await prisma.outboxEvent.create({
        data: eventData({ nextAttemptAt: startedAt }),
      });
      const first = new OutboxDispatcherService(
        prisma,
        new OutboxService(),
        configuredClient,
      );
      const second = new OutboxDispatcherService(
        prisma,
        new OutboxService(),
        configuredClient,
      );
      const results = await Promise.all([
        first.claimNextEvent(startedAt),
        second.claimNextEvent(startedAt),
      ]);
      expect(results.filter((result) => result !== null)).toHaveLength(1);
      expect(results.filter((result) => result === null)).toHaveLength(1);
      await expect(
        prisma.outboxDeliveryAttempt.count({ where: { eventId: event.id } }),
      ).resolves.toBe(1);
    });

    it('rolls the entire claim transaction back if the final lookup fails', async () => {
      const event = await prisma.outboxEvent.create({
        data: eventData({ nextAttemptAt: startedAt }),
      });
      const failure = new Error('Fictional dispatcher lookup failure');
      const failingPrisma = prisma.$extends({
        query: {
          outboxEvent: {
            findUniqueOrThrow() {
              throw failure;
            },
          },
        },
      });
      const dispatcher = new OutboxDispatcherService(
        failingPrisma as unknown as PrismaService,
        new OutboxService(),
        configuredClient,
      );
      await expect(dispatcher.claimNextEvent(startedAt)).rejects.toBe(failure);
      await expect(
        prisma.outboxEvent.findUnique({ where: { id: event.id } }),
      ).resolves.toEqual(event);
      await expect(
        prisma.outboxDeliveryAttempt.count({ where: { eventId: event.id } }),
      ).resolves.toBe(0);
    });
  });

  describe('Single event dispatch with database persistence', () => {
    const outbox = new OutboxService();

    function sender() {
      const client = new N8NWebhookClient({
        webhookUrl: 'http://localhost:5678/webhook/fictional-dispatch',
        webhookSecret: 'fictional-outgoing-secret',
      });
      const send = jest.spyOn(client, 'send');
      const dispatcher = new OutboxDispatcherService(prisma, outbox, client);
      return { send, dispatcher };
    }

    it('leaves due work untouched when delivery is disabled', async () => {
      const event = await prisma.outboxEvent.create({
        data: eventData({ nextAttemptAt: startedAt }),
      });
      const dispatcher = new OutboxDispatcherService(
        prisma,
        outbox,
        new N8NWebhookClient(null),
      );
      await expect(dispatcher.dispatchNext()).resolves.toEqual({
        status: 'disabled',
      });
      await expect(
        prisma.outboxEvent.findUnique({ where: { id: event.id } }),
      ).resolves.toEqual(event);
      await expect(
        prisma.outboxDeliveryAttempt.count({ where: { eventId: event.id } }),
      ).resolves.toBe(0);
    });

    it('calls the sender after ownership commits and persists confirmed preview delivery', async () => {
      const event = await prisma.outboxEvent.create({
        data: eventData({ nextAttemptAt: startedAt }),
      });
      const { send, dispatcher } = sender();
      const preview = new NotificationPreviewService(prisma);
      send.mockImplementation(async (envelope) => {
        // This read uses another database operation, outside the claim transaction.
        const stored = await prisma.outboxEvent.findUniqueOrThrow({
          where: { id: event.id },
        });
        expect(stored.status).toBe(OutboxStatus.PROCESSING);
        expect(stored.attemptCount).toBe(1);
        await expect(
          prisma.outboxDeliveryAttempt.count({
            where: { eventId: event.id, status: OutboxAttemptStatus.STARTED },
          }),
        ).resolves.toBe(1);
        expect(envelope.eventId).toBe(event.id);
        const confirmation = await preview.processSubmission(envelope.eventId);
        return { status: 'processed', httpStatus: 200, confirmation };
      });
      await expect(dispatcher.dispatchNext()).resolves.toEqual({
        status: 'delivered',
        eventId: event.id,
      });
      expect(send).toHaveBeenCalledTimes(1);
      await expect(
        prisma.outboxEvent.findUnique({ where: { id: event.id } }),
      ).resolves.toMatchObject({
        status: OutboxStatus.DELIVERED,
        attemptCount: 1,
        leaseToken: null,
        lastError: null,
      });
      await expect(
        prisma.outboxDeliveryAttempt.findMany({ where: { eventId: event.id } }),
      ).resolves.toEqual([
        expect.objectContaining({
          status: OutboxAttemptStatus.SUCCEEDED,
          httpStatus: 200,
          finishedAt: expect.any(Date),
        }),
      ]);
      await expect(
        prisma.notificationPreview.count({ where: { eventId: event.id } }),
      ).resolves.toBe(1);
    });

    it.each([
      {
        status: 'failed',
        httpStatus: null,
        reason: 'network',
        retryable: true,
      },
      {
        status: 'failed',
        httpStatus: 503,
        reason: 'http_error',
        retryable: true,
      },
      {
        status: 'failed',
        httpStatus: 200,
        reason: 'invalid_confirmation',
        retryable: false,
      },
    ] as const)(
      'persists $reason using the sender retry policy',
      async (failure) => {
        const event = await prisma.outboxEvent.create({
          data: eventData({ nextAttemptAt: startedAt }),
        });
        const { send, dispatcher } = sender();
        send.mockResolvedValue(failure);
        await expect(dispatcher.dispatchNext()).resolves.toEqual({
          status: 'attempt_failed',
          eventId: event.id,
          reason: failure.reason,
        });
        await expect(
          prisma.outboxEvent.findUnique({ where: { id: event.id } }),
        ).resolves.toMatchObject({
          status: failure.retryable
            ? OutboxStatus.PENDING
            : OutboxStatus.FAILED,
          lastError: failure.reason,
          attemptCount: 1,
          leaseToken: null,
          deliveredAt: null,
        });
        await expect(
          prisma.outboxDeliveryAttempt.findMany({
            where: { eventId: event.id },
          }),
        ).resolves.toEqual([
          expect.objectContaining({
            status: OutboxAttemptStatus.FAILED,
            error: failure.reason,
            httpStatus: failure.httpStatus,
          }),
        ]);
      },
    );

    it('marks an invalid stored payload terminal without calling the sender', async () => {
      const event = await prisma.outboxEvent.create({
        data: eventData({ payload: {}, nextAttemptAt: startedAt }),
      });
      const { send, dispatcher } = sender();
      await expect(dispatcher.dispatchNext()).resolves.toEqual({
        status: 'attempt_failed',
        eventId: event.id,
        reason: 'invalid_event',
      });
      expect(send).not.toHaveBeenCalled();
      await expect(
        prisma.outboxEvent.findUnique({ where: { id: event.id } }),
      ).resolves.toMatchObject({
        status: OutboxStatus.FAILED,
        lastError: 'invalid_event',
        leaseToken: null,
      });
      await expect(
        prisma.outboxDeliveryAttempt.findMany({ where: { eventId: event.id } }),
      ).resolves.toEqual([
        expect.objectContaining({
          status: OutboxAttemptStatus.FAILED,
          error: 'invalid_event',
          httpStatus: null,
        }),
      ]);
    });

    it('does not overwrite an expired lease after the receiver processes the event', async () => {
      const event = await prisma.outboxEvent.create({
        data: eventData({ nextAttemptAt: startedAt }),
      });
      const { send, dispatcher } = sender();
      send.mockImplementation(async (envelope) => {
        const confirmation = await new NotificationPreviewService(
          prisma,
        ).processSubmission(envelope.eventId);
        await prisma.outboxEvent.update({
          where: { id: event.id },
          data: { leaseExpiresAt: new Date(Date.now() - 1) },
        });
        return { status: 'processed', httpStatus: 200, confirmation };
      });
      await expect(dispatcher.dispatchNext()).resolves.toEqual({
        status: 'lease_lost',
        eventId: event.id,
      });
      await expect(
        prisma.outboxEvent.findUnique({ where: { id: event.id } }),
      ).resolves.toMatchObject({
        status: OutboxStatus.PROCESSING,
        deliveredAt: null,
      });
      await expect(
        prisma.outboxDeliveryAttempt.findMany({ where: { eventId: event.id } }),
      ).resolves.toEqual([
        expect.objectContaining({
          status: OutboxAttemptStatus.STARTED,
          finishedAt: null,
        }),
      ]);
      await expect(
        prisma.notificationPreview.count({ where: { eventId: event.id } }),
      ).resolves.toBe(1);
    });
  });

  describe('Dispatcher expired lease recovery transaction', () => {
    const outbox = new OutboxService();
    async function fixture(previousAttempts = 0) {
      const pending = await prisma.outboxEvent.create({
        data: eventData({
          nextAttemptAt: startedAt,
          attemptCount: previousAttempts,
        }),
      });
      const event = await prisma.$transaction((tx) =>
        outbox.tryClaimEvent(pending, startedAt, tx),
      );
      const attempt = await prisma.outboxDeliveryAttempt.findUniqueOrThrow({
        where: { leaseToken: event!.leaseToken! },
      });
      return {
        event: event!,
        attempt,
        dispatcher: new OutboxDispatcherService(
          prisma,
          outbox,
          new N8NWebhookClient(null),
        ),
      };
    }

    it('returns false when there is no expired work', async () => {
      const dispatcher = new OutboxDispatcherService(
        prisma,
        outbox,
        new N8NWebhookClient(null),
      );
      await expect(
        dispatcher.recoverNextExpiredEvent(finishedAt),
      ).resolves.toBe(false);
    });

    it.each([0, 4])(
      'commits event recovery and attempt expiry together after %s previous attempts',
      async (previousAttempts) => {
        const { event, attempt, dispatcher } = await fixture(previousAttempts);
        await expect(
          dispatcher.recoverNextExpiredEvent(event.leaseExpiresAt!),
        ).resolves.toBe(true);
        await expect(
          prisma.outboxEvent.findUnique({ where: { id: event.id } }),
        ).resolves.toMatchObject({
          status:
            previousAttempts === 0 ? OutboxStatus.PENDING : OutboxStatus.FAILED,
          attemptCount: event.attemptCount,
          leaseToken: null,
          leaseExpiresAt: null,
          lastError: 'lease_expired',
        });
        await expect(
          prisma.outboxDeliveryAttempt.findUnique({
            where: { id: attempt.id },
          }),
        ).resolves.toMatchObject({
          status: OutboxAttemptStatus.LEASE_EXPIRED,
          finishedAt: event.leaseExpiresAt,
          httpStatus: null,
          error: 'lease_expired',
        });
      },
    );

    it('leaves an unexpired event and its attempt untouched', async () => {
      const { event, attempt, dispatcher } = await fixture();
      await expect(
        dispatcher.recoverNextExpiredEvent(finishedAt),
      ).resolves.toBe(false);
      await expect(
        prisma.outboxEvent.findUnique({ where: { id: event.id } }),
      ).resolves.toEqual(event);
      await expect(
        prisma.outboxDeliveryAttempt.findUnique({ where: { id: attempt.id } }),
      ).resolves.toEqual(attempt);
    });

    it('rolls event recovery back when the active attempt is missing', async () => {
      const { event, attempt, dispatcher } = await fixture();
      await prisma.outboxDeliveryAttempt.delete({ where: { id: attempt.id } });
      await expect(
        dispatcher.recoverNextExpiredEvent(event.leaseExpiresAt!),
      ).rejects.toThrow('Active delivery attempt not found');
      await expect(
        prisma.outboxEvent.findUnique({ where: { id: event.id } }),
      ).resolves.toEqual(event);
    });

    it('allows only one concurrent recovery of a single expired event', async () => {
      const { event, attempt, dispatcher } = await fixture();
      const results = await Promise.all(
        [0, 1].map(() =>
          dispatcher.recoverNextExpiredEvent(event.leaseExpiresAt!),
        ),
      );
      expect(results.filter(Boolean)).toHaveLength(1);
      expect(results.filter((result) => !result)).toHaveLength(1);
      await expect(
        prisma.outboxDeliveryAttempt.findUnique({ where: { id: attempt.id } }),
      ).resolves.toMatchObject({ status: OutboxAttemptStatus.LEASE_EXPIRED });
    });
  });

  describe('Expired attempt completion', () => {
    const service = new OutboxService();
    async function fixture(previousAttempts = 0) {
      const pending = await prisma.outboxEvent.create({
        data: eventData({
          nextAttemptAt: startedAt,
          attemptCount: previousAttempts,
        }),
      });
      const event = await prisma.$transaction((tx) =>
        service.tryClaimEvent(pending, startedAt, tx),
      );
      const attempt = await prisma.outboxDeliveryAttempt.findUniqueOrThrow({
        where: { leaseToken: event!.leaseToken! },
      });
      return { event: event!, attempt };
    }

    it('records an unknown outcome without changing the event', async () => {
      const { event, attempt } = await fixture();
      await prisma.$transaction((tx) =>
        service.finishExpiredAttempt(
          event.id,
          attempt.leaseToken,
          event.leaseExpiresAt!,
          tx,
        ),
      );
      await expect(
        prisma.outboxDeliveryAttempt.findUnique({ where: { id: attempt.id } }),
      ).resolves.toEqual({
        ...attempt,
        status: OutboxAttemptStatus.LEASE_EXPIRED,
        finishedAt: event.leaseExpiresAt,
        httpStatus: null,
        error: 'lease_expired',
      });
      await expect(
        prisma.outboxEvent.findUnique({ where: { id: event.id } }),
      ).resolves.toEqual(event);
    });

    it.each(['eventId', 'leaseToken'] as const)(
      'rejects mismatched %s without changing the attempt',
      async (mismatch) => {
        const { event, attempt } = await fixture();
        await expect(
          prisma.$transaction((tx) =>
            service.finishExpiredAttempt(
              mismatch === 'eventId' ? randomUUID() : event.id,
              mismatch === 'leaseToken' ? randomUUID() : attempt.leaseToken,
              event.leaseExpiresAt!,
              tx,
            ),
          ),
        ).rejects.toThrow('Active delivery attempt not found');
        await expect(
          prisma.outboxDeliveryAttempt.findUnique({
            where: { id: attempt.id },
          }),
        ).resolves.toEqual(attempt);
      },
    );

    it.each([
      OutboxAttemptStatus.SUCCEEDED,
      OutboxAttemptStatus.FAILED,
      OutboxAttemptStatus.LEASE_EXPIRED,
    ])('does not overwrite an attempt already in %s', async (status) => {
      const { event, attempt } = await fixture();
      const completed = await prisma.outboxDeliveryAttempt.update({
        where: { id: attempt.id },
        data: {
          status,
          finishedAt,
          httpStatus: status === OutboxAttemptStatus.SUCCEEDED ? 200 : null,
          error: 'Fictional prior outcome',
        },
      });
      await expect(
        prisma.$transaction((tx) =>
          service.finishExpiredAttempt(
            event.id,
            attempt.leaseToken,
            event.leaseExpiresAt!,
            tx,
          ),
        ),
      ).rejects.toThrow('Active delivery attempt not found');
      await expect(
        prisma.outboxDeliveryAttempt.findUnique({ where: { id: attempt.id } }),
      ).resolves.toEqual(completed);
    });

    it('rejects a missing attempt', async () => {
      await expect(
        prisma.$transaction((tx) =>
          service.finishExpiredAttempt(
            randomUUID(),
            randomUUID(),
            finishedAt,
            tx,
          ),
        ),
      ).rejects.toThrow('Active delivery attempt not found');
    });

    it('allows only one concurrent expiry update', async () => {
      const { event, attempt } = await fixture();
      const results = await Promise.allSettled(
        [0, 1].map(() =>
          prisma.$transaction((tx) =>
            service.finishExpiredAttempt(
              event.id,
              attempt.leaseToken,
              event.leaseExpiresAt!,
              tx,
            ),
          ),
        ),
      );
      expect(
        results.filter((result) => result.status === 'fulfilled'),
      ).toHaveLength(1);
      expect(
        results.filter((result) => result.status === 'rejected'),
      ).toHaveLength(1);
    });

    it.each([0, 4])(
      'commits recovery and expiry together after %s previous attempts',
      async (previousAttempts) => {
        const { event, attempt } = await fixture(previousAttempts);
        const referenceTime = event.leaseExpiresAt!;
        await prisma.$transaction(async (tx) => {
          expect(
            await service.tryRecoverExpiredEvent(
              event.id,
              attempt.leaseToken,
              event.attemptCount,
              event.attemptLimit,
              referenceTime,
              tx,
            ),
          ).toBe(true);
          await service.finishExpiredAttempt(
            event.id,
            attempt.leaseToken,
            referenceTime,
            tx,
          );
        });
        await expect(
          prisma.outboxEvent.findUnique({ where: { id: event.id } }),
        ).resolves.toMatchObject({
          status:
            previousAttempts === 0 ? OutboxStatus.PENDING : OutboxStatus.FAILED,
          attemptCount: event.attemptCount,
          leaseToken: null,
          lastError: 'lease_expired',
        });
        await expect(
          prisma.outboxDeliveryAttempt.findUnique({
            where: { id: attempt.id },
          }),
        ).resolves.toMatchObject({
          status: OutboxAttemptStatus.LEASE_EXPIRED,
          finishedAt: referenceTime,
          httpStatus: null,
          error: 'lease_expired',
        });
      },
    );

    it('rolls recovery back when the active attempt is missing', async () => {
      const { event, attempt } = await fixture();
      await prisma.outboxDeliveryAttempt.delete({ where: { id: attempt.id } });
      await expect(
        prisma.$transaction(async (tx) => {
          expect(
            await service.tryRecoverExpiredEvent(
              event.id,
              attempt.leaseToken,
              event.attemptCount,
              event.attemptLimit,
              event.leaseExpiresAt!,
              tx,
            ),
          ).toBe(true);
          await service.finishExpiredAttempt(
            event.id,
            attempt.leaseToken,
            event.leaseExpiresAt!,
            tx,
          );
        }),
      ).rejects.toThrow('Active delivery attempt not found');
      await expect(
        prisma.outboxEvent.findUnique({ where: { id: event.id } }),
      ).resolves.toEqual(event);
    });

    it('rolls both expiry updates back when the caller fails afterwards', async () => {
      const { event, attempt } = await fixture();
      const failure = new Error('Fictional later expiry transaction failure');
      await expect(
        prisma.$transaction(async (tx) => {
          expect(
            await service.tryRecoverExpiredEvent(
              event.id,
              attempt.leaseToken,
              event.attemptCount,
              event.attemptLimit,
              event.leaseExpiresAt!,
              tx,
            ),
          ).toBe(true);
          await service.finishExpiredAttempt(
            event.id,
            attempt.leaseToken,
            event.leaseExpiresAt!,
            tx,
          );
          throw failure;
        }),
      ).rejects.toBe(failure);
      await expect(
        prisma.outboxEvent.findUnique({ where: { id: event.id } }),
      ).resolves.toEqual(event);
      await expect(
        prisma.outboxDeliveryAttempt.findUnique({ where: { id: attempt.id } }),
      ).resolves.toEqual(attempt);
    });
  });

  describe('Conditional expired event recovery', () => {
    const service = new OutboxService();
    async function fixture(attemptCount = 1) {
      return prisma.outboxEvent.create({
        data: eventData({
          status: OutboxStatus.PROCESSING,
          attemptCount,
          leaseToken: randomUUID(),
          leaseExpiresAt: finishedAt,
          lastError: 'Fictional previous failure',
        }),
      });
    }

    it.each([
      { count: 2, limit: 3, expected: OutboxStatus.PENDING },
      { count: 3, limit: 3, expected: OutboxStatus.FAILED },
      { count: 5, limit: 6, expected: OutboxStatus.PENDING },
      { count: 6, limit: 6, expected: OutboxStatus.FAILED },
    ])(
      'recovers expired attempt $count under its stored limit $limit as $expected',
      async ({ count, limit, expected }) => {
        const event = await prisma.outboxEvent.create({
          data: eventData({
            status: OutboxStatus.PROCESSING,
            attemptCount: count,
            attemptLimit: limit,
            leaseToken: randomUUID(),
            leaseExpiresAt: finishedAt,
          }),
        });
        await expect(
          prisma.$transaction((tx) =>
            service.tryRecoverExpiredEvent(
              event.id,
              event.leaseToken!,
              count,
              limit,
              finishedAt,
              tx,
            ),
          ),
        ).resolves.toBe(true);
        await expect(
          prisma.outboxEvent.findUnique({ where: { id: event.id } }),
        ).resolves.toMatchObject({
          status: expected,
          attemptCount: count,
          attemptLimit: limit,
          leaseToken: null,
          leaseExpiresAt: null,
          lastError: 'lease_expired',
        });
      },
    );

    it('rejects a stale allowance without changing the event', async () => {
      const event = await fixture();
      await expect(
        prisma.$transaction((tx) =>
          service.tryRecoverExpiredEvent(
            event.id,
            event.leaseToken!,
            event.attemptCount,
            event.attemptLimit + 1,
            finishedAt,
            tx,
          ),
        ),
      ).resolves.toBe(false);
      await expect(
        prisma.outboxEvent.findUnique({ where: { id: event.id } }),
      ).resolves.toEqual(event);
    });

    it.each([
      { attemptLimit: 0 },
      { attemptLimit: -1 },
      { attemptLimit: 2, attemptCount: 3 },
    ])(
      'rejects an invalid attempt allowance at the database boundary %#',
      async (overrides) => {
        await expect(
          prisma.outboxEvent.create({ data: eventData(overrides) }),
        ).rejects.toThrow(/OutboxEvent_attemptLimit_/);
        const original = await prisma.outboxEvent.create({ data: eventData() });
        await expect(
          prisma.outboxEvent.update({
            where: { id: original.id },
            data: overrides,
          }),
        ).rejects.toThrow(/OutboxEvent_attemptLimit_/);
        await expect(
          prisma.outboxEvent.findUnique({ where: { id: original.id } }),
        ).resolves.toEqual(original);
      },
    );

    it.each([
      { attemptCount: 1, delay: 5000 },
      { attemptCount: 4, delay: 40000 },
    ])(
      'reschedules expired attempt $attemptCount with its retry delay',
      async ({ attemptCount, delay }) => {
        const event = await fixture(attemptCount);
        await expect(
          prisma.$transaction((tx) =>
            service.tryRecoverExpiredEvent(
              event.id,
              event.leaseToken!,
              attemptCount,
              event.attemptLimit,
              finishedAt,
              tx,
            ),
          ),
        ).resolves.toBe(true);
        await expect(
          prisma.outboxEvent.findUnique({ where: { id: event.id } }),
        ).resolves.toEqual({
          ...event,
          status: OutboxStatus.PENDING,
          nextAttemptAt: new Date(finishedAt.getTime() + delay),
          leaseToken: null,
          leaseExpiresAt: null,
          lastError: 'lease_expired',
          updatedAt: expect.any(Date),
        });
      },
    );

    it.each([5, 6])(
      'marks expired attempt %s terminal without resetting its count',
      async (attemptCount) => {
        const event = await fixture(attemptCount);
        await expect(
          prisma.$transaction((tx) =>
            service.tryRecoverExpiredEvent(
              event.id,
              event.leaseToken!,
              attemptCount,
              event.attemptLimit,
              finishedAt,
              tx,
            ),
          ),
        ).resolves.toBe(true);
        await expect(
          prisma.outboxEvent.findUnique({ where: { id: event.id } }),
        ).resolves.toMatchObject({
          status: OutboxStatus.FAILED,
          attemptCount,
          nextAttemptAt: finishedAt,
          leaseToken: null,
          leaseExpiresAt: null,
          lastError: 'lease_expired',
          deliveredAt: null,
        });
      },
    );

    it.each([-1, 0, 1])(
      'checks recovery at expiry offset %s ms',
      async (offset) => {
        const event = await fixture();
        const referenceTime = new Date(finishedAt.getTime() + offset);
        await expect(
          prisma.$transaction((tx) =>
            service.tryRecoverExpiredEvent(
              event.id,
              event.leaseToken!,
              1,
              event.attemptLimit,
              referenceTime,
              tx,
            ),
          ),
        ).resolves.toBe(offset >= 0);
        if (offset < 0) {
          await expect(
            prisma.outboxEvent.findUnique({ where: { id: event.id } }),
          ).resolves.toEqual(event);
        }
      },
    );

    it.each(['eventId', 'leaseToken', 'attemptCount'] as const)(
      'rejects stale %s without modifying the event',
      async (mismatch) => {
        const event = await fixture();
        await expect(
          prisma.$transaction((tx) =>
            service.tryRecoverExpiredEvent(
              mismatch === 'eventId' ? randomUUID() : event.id,
              mismatch === 'leaseToken' ? randomUUID() : event.leaseToken!,
              mismatch === 'attemptCount' ? 2 : 1,
              event.attemptLimit,
              finishedAt,
              tx,
            ),
          ),
        ).resolves.toBe(false);
        await expect(
          prisma.outboxEvent.findUnique({ where: { id: event.id } }),
        ).resolves.toEqual(event);
      },
    );

    it.each([
      OutboxStatus.PENDING,
      OutboxStatus.FAILED,
      OutboxStatus.DELIVERED,
    ])('does not recover an event in %s', async (status) => {
      const event = await prisma.outboxEvent.create({
        data: eventData({
          status,
          attemptCount: 1,
          deliveredAt: status === OutboxStatus.DELIVERED ? startedAt : null,
        }),
      });
      await expect(
        prisma.$transaction((tx) =>
          service.tryRecoverExpiredEvent(
            event.id,
            randomUUID(),
            1,
            event.attemptLimit,
            finishedAt,
            tx,
          ),
        ),
      ).resolves.toBe(false);
      await expect(
        prisma.outboxEvent.findUnique({ where: { id: event.id } }),
      ).resolves.toEqual(event);
    });

    it('allows only one concurrent recovery of the expired lease', async () => {
      const event = await fixture();
      const results = await Promise.all(
        [0, 1].map(() =>
          prisma.$transaction((tx) =>
            service.tryRecoverExpiredEvent(
              event.id,
              event.leaseToken!,
              1,
              event.attemptLimit,
              finishedAt,
              tx,
            ),
          ),
        ),
      );
      expect(results.filter(Boolean)).toHaveLength(1);
      expect(results.filter((result) => !result)).toHaveLength(1);
    });

    it('rolls recovery back when the caller transaction fails', async () => {
      const event = await fixture();
      const failure = new Error('Fictional recovery transaction failure');
      await expect(
        prisma.$transaction(async (tx) => {
          expect(
            await service.tryRecoverExpiredEvent(
              event.id,
              event.leaseToken!,
              1,
              event.attemptLimit,
              finishedAt,
              tx,
            ),
          ).toBe(true);
          throw failure;
        }),
      ).rejects.toBe(failure);
      await expect(
        prisma.outboxEvent.findUnique({ where: { id: event.id } }),
      ).resolves.toEqual(event);
    });

    it('prevents the old worker from overwriting a newly claimed lease', async () => {
      const event = await fixture();
      await prisma.$transaction((tx) =>
        service.tryRecoverExpiredEvent(
          event.id,
          event.leaseToken!,
          1,
          event.attemptLimit,
          finishedAt,
          tx,
        ),
      );
      const pending = await prisma.outboxEvent.findUniqueOrThrow({
        where: { id: event.id },
      });
      const nextTime = pending.nextAttemptAt;
      const claimed = await prisma.$transaction((tx) =>
        service.tryClaimEvent(pending, nextTime, tx),
      );
      expect(claimed!.leaseToken).not.toBe(event.leaseToken);
      await expect(
        prisma.$transaction((tx) =>
          service.tryMarkDelivered(event.id, event.leaseToken!, nextTime, tx),
        ),
      ).resolves.toBe(false);
      await expect(
        prisma.$transaction((tx) =>
          service.tryRecordFailure(
            event.id,
            event.leaseToken!,
            1,
            event.attemptLimit,
            {
              status: 'failed',
              reason: 'network',
              retryable: true,
              httpStatus: null,
            },
            nextTime,
            tx,
          ),
        ),
      ).resolves.toBe(false);
      await expect(
        prisma.$transaction((tx) =>
          service.tryRecoverExpiredEvent(
            event.id,
            event.leaseToken!,
            1,
            event.attemptLimit,
            claimed!.leaseExpiresAt!,
            tx,
          ),
        ),
      ).resolves.toBe(false);
      await expect(
        prisma.outboxEvent.findUnique({ where: { id: event.id } }),
      ).resolves.toEqual(claimed);
    });
  });

  describe('Expired lease candidate selection', () => {
    const service = new OutboxService();

    function expiredData(
      overrides: Partial<Prisma.OutboxEventUncheckedCreateInput> = {},
    ) {
      return eventData({
        status: OutboxStatus.PROCESSING,
        leaseToken: randomUUID(),
        leaseExpiresAt: startedAt,
        ...overrides,
      });
    }

    it('returns null when there is no expired work', async () => {
      await expect(
        prisma.$transaction((tx) =>
          service.findNextExpiredEvent(startedAt, tx),
        ),
      ).resolves.toBeNull();
    });

    it.each([-1, 0, 1])('checks expiry at offset %s ms', async (offset) => {
      const event = await prisma.outboxEvent.create({
        data: expiredData({
          leaseExpiresAt: new Date(startedAt.getTime() + offset),
        }),
      });
      const result = await prisma.$transaction((tx) =>
        service.findNextExpiredEvent(startedAt, tx),
      );
      expect(result).toEqual(offset <= 0 ? event : null);
      await expect(
        prisma.outboxEvent.findUnique({ where: { id: event.id } }),
      ).resolves.toEqual(event);
      await expect(
        prisma.outboxDeliveryAttempt.count({ where: { eventId: event.id } }),
      ).resolves.toBe(0);
    });

    it.each([
      OutboxStatus.PENDING,
      OutboxStatus.FAILED,
      OutboxStatus.DELIVERED,
    ])('excludes events in %s', async (status) => {
      await prisma.outboxEvent.create({
        data: eventData({
          status,
          deliveredAt: status === OutboxStatus.DELIVERED ? startedAt : null,
        }),
      });
      await expect(
        prisma.$transaction((tx) =>
          service.findNextExpiredEvent(startedAt, tx),
        ),
      ).resolves.toBeNull();
    });

    it('selects the earliest expiry even if that event was created later', async () => {
      await prisma.outboxEvent.create({
        data: expiredData({ createdAt: startedAt, leaseExpiresAt: finishedAt }),
      });
      const earliest = await prisma.outboxEvent.create({
        data: expiredData({ createdAt: finishedAt, leaseExpiresAt: startedAt }),
      });
      await expect(
        prisma.$transaction((tx) =>
          service.findNextExpiredEvent(finishedAt, tx),
        ),
      ).resolves.toEqual(earliest);
    });

    it('breaks an expiry tie by creation time', async () => {
      await prisma.outboxEvent.create({
        data: expiredData({ createdAt: finishedAt }),
      });
      const earliest = await prisma.outboxEvent.create({
        data: expiredData({ createdAt: startedAt }),
      });
      await expect(
        prisma.$transaction((tx) =>
          service.findNextExpiredEvent(finishedAt, tx),
        ),
      ).resolves.toEqual(earliest);
    });

    it('breaks expiry and creation ties by ID', async () => {
      const ids = [randomUUID(), randomUUID()].sort();
      await prisma.outboxEvent.create({
        data: expiredData({ id: ids[1], createdAt: startedAt }),
      });
      const first = await prisma.outboxEvent.create({
        data: expiredData({ id: ids[0], createdAt: startedAt }),
      });
      await expect(
        prisma.$transaction((tx) =>
          service.findNextExpiredEvent(finishedAt, tx),
        ),
      ).resolves.toEqual(first);
    });
  });

  describe('Failed attempt completion', () => {
    const service = new OutboxService();
    const failure: Extract<N8nDeliveryResult, { status: 'failed' }> = {
      status: 'failed',
      httpStatus: null,
      reason: 'network',
      retryable: true,
    };

    async function fixture() {
      const pending = await prisma.outboxEvent.create({
        data: eventData({ nextAttemptAt: startedAt }),
      });
      const event = await prisma.$transaction((tx) =>
        service.tryClaimEvent(pending, startedAt, tx),
      );
      const attempt = await prisma.outboxDeliveryAttempt.findUniqueOrThrow({
        where: { leaseToken: event!.leaseToken! },
      });
      return { event: event!, attempt };
    }

    it.each([
      { ...failure },
      { ...failure, httpStatus: 503, reason: 'http_error' as const },
      {
        ...failure,
        httpStatus: 200,
        reason: 'invalid_confirmation' as const,
        retryable: false,
      },
    ])(
      'records HTTP $httpStatus and reason $reason without changing the event',
      async (result) => {
        const { event, attempt } = await fixture();
        await prisma.$transaction((tx) =>
          service.finishFailedAttempt(
            event.id,
            attempt.leaseToken,
            result,
            finishedAt,
            tx,
          ),
        );
        await expect(
          prisma.outboxDeliveryAttempt.findUnique({
            where: { id: attempt.id },
          }),
        ).resolves.toEqual({
          ...attempt,
          status: OutboxAttemptStatus.FAILED,
          httpStatus: result.httpStatus,
          finishedAt,
          error: result.reason,
        });
        await expect(
          prisma.outboxEvent.findUnique({ where: { id: event.id } }),
        ).resolves.toEqual(event);
      },
    );

    it.each(['eventId', 'leaseToken'] as const)(
      'rejects a mismatched %s without changing the attempt',
      async (mismatch) => {
        const { event, attempt } = await fixture();
        await expect(
          prisma.$transaction((tx) =>
            service.finishFailedAttempt(
              mismatch === 'eventId' ? randomUUID() : event.id,
              mismatch === 'leaseToken' ? randomUUID() : attempt.leaseToken,
              failure,
              finishedAt,
              tx,
            ),
          ),
        ).rejects.toThrow('Active delivery attempt not found');
        await expect(
          prisma.outboxDeliveryAttempt.findUnique({
            where: { id: attempt.id },
          }),
        ).resolves.toEqual(attempt);
      },
    );

    it.each([
      OutboxAttemptStatus.SUCCEEDED,
      OutboxAttemptStatus.FAILED,
      OutboxAttemptStatus.LEASE_EXPIRED,
    ])('preserves an attempt already marked %s', async (status) => {
      const { event, attempt } = await fixture();
      const completed = await prisma.outboxDeliveryAttempt.update({
        where: { id: attempt.id },
        data: {
          status,
          finishedAt,
          httpStatus: status === OutboxAttemptStatus.SUCCEEDED ? 200 : null,
          error: 'Fictional historical result',
        },
      });
      await expect(
        prisma.$transaction((tx) =>
          service.finishFailedAttempt(
            event.id,
            attempt.leaseToken,
            failure,
            finishedAt,
            tx,
          ),
        ),
      ).rejects.toThrow('Active delivery attempt not found');
      await expect(
        prisma.outboxDeliveryAttempt.findUnique({ where: { id: attempt.id } }),
      ).resolves.toEqual(completed);
    });

    it('rejects a missing attempt', async () => {
      await expect(
        prisma.$transaction((tx) =>
          service.finishFailedAttempt(
            randomUUID(),
            randomUUID(),
            failure,
            finishedAt,
            tx,
          ),
        ),
      ).rejects.toThrow('Active delivery attempt not found');
    });

    it('allows only one concurrent failure completion', async () => {
      const { event, attempt } = await fixture();
      const results = await Promise.allSettled(
        [0, 1].map(() =>
          prisma.$transaction((tx) =>
            service.finishFailedAttempt(
              event.id,
              attempt.leaseToken,
              failure,
              finishedAt,
              tx,
            ),
          ),
        ),
      );
      expect(
        results.filter((result) => result.status === 'fulfilled'),
      ).toHaveLength(1);
      expect(
        results.filter((result) => result.status === 'rejected'),
      ).toHaveLength(1);
    });

    it.each([true, false])(
      'commits the failure pair atomically when retryable=%s',
      async (retryable) => {
        const { event, attempt } = await fixture();
        const result = { ...failure, retryable };
        await prisma.$transaction(async (tx) => {
          expect(
            await service.tryRecordFailure(
              event.id,
              attempt.leaseToken,
              event.attemptCount,
              event.attemptLimit,
              result,
              finishedAt,
              tx,
            ),
          ).toBe(true);
          await service.finishFailedAttempt(
            event.id,
            attempt.leaseToken,
            result,
            finishedAt,
            tx,
          );
        });
        await expect(
          prisma.outboxEvent.findUnique({ where: { id: event.id } }),
        ).resolves.toMatchObject({
          status: retryable ? OutboxStatus.PENDING : OutboxStatus.FAILED,
          lastError: 'network',
          leaseToken: null,
        });
        await expect(
          prisma.outboxDeliveryAttempt.findUnique({
            where: { id: attempt.id },
          }),
        ).resolves.toMatchObject({
          status: OutboxAttemptStatus.FAILED,
          finishedAt,
          error: 'network',
        });
      },
    );

    it('rolls event rescheduling back if the active attempt is missing', async () => {
      const { event, attempt } = await fixture();
      await prisma.outboxDeliveryAttempt.delete({ where: { id: attempt.id } });
      await expect(
        prisma.$transaction(async (tx) => {
          expect(
            await service.tryRecordFailure(
              event.id,
              attempt.leaseToken,
              event.attemptCount,
              event.attemptLimit,
              failure,
              finishedAt,
              tx,
            ),
          ).toBe(true);
          await service.finishFailedAttempt(
            event.id,
            attempt.leaseToken,
            failure,
            finishedAt,
            tx,
          );
        }),
      ).rejects.toThrow('Active delivery attempt not found');
      await expect(
        prisma.outboxEvent.findUnique({ where: { id: event.id } }),
      ).resolves.toEqual(event);
    });

    it('rolls both failure updates back when its caller fails afterwards', async () => {
      const { event, attempt } = await fixture();
      const error = new Error('Fictional failure completion transaction error');
      await expect(
        prisma.$transaction(async (tx) => {
          expect(
            await service.tryRecordFailure(
              event.id,
              attempt.leaseToken,
              event.attemptCount,
              event.attemptLimit,
              failure,
              finishedAt,
              tx,
            ),
          ).toBe(true);
          await service.finishFailedAttempt(
            event.id,
            attempt.leaseToken,
            failure,
            finishedAt,
            tx,
          );
          throw error;
        }),
      ).rejects.toBe(error);
      await expect(
        prisma.outboxEvent.findUnique({ where: { id: event.id } }),
      ).resolves.toEqual(event);
      await expect(
        prisma.outboxDeliveryAttempt.findUnique({ where: { id: attempt.id } }),
      ).resolves.toEqual(attempt);
    });
  });

  describe('Conditional delivery failure recording', () => {
    const service = new OutboxService();
    const failure = {
      status: 'failed',
      httpStatus: null,
      reason: 'network',
      retryable: true,
    } as const;

    async function processingEvent(attemptCount = 1) {
      return prisma.outboxEvent.create({
        data: eventData({
          status: OutboxStatus.PROCESSING,
          attemptCount,
          leaseToken: randomUUID(),
          leaseExpiresAt: new Date(finishedAt.getTime() + 30_000),
          lastError: 'Fictional earlier error',
        }),
      });
    }

    it.each([
      { count: 2, limit: 3, retryable: true, expected: OutboxStatus.PENDING },
      { count: 3, limit: 3, retryable: true, expected: OutboxStatus.FAILED },
      { count: 5, limit: 6, retryable: true, expected: OutboxStatus.PENDING },
      { count: 6, limit: 6, retryable: true, expected: OutboxStatus.FAILED },
      { count: 1, limit: 6, retryable: false, expected: OutboxStatus.FAILED },
    ])(
      'records failed attempt $count under limit $limit with retryable=$retryable as $expected',
      async ({ count, limit, retryable, expected }) => {
        const event = await prisma.outboxEvent.create({
          data: eventData({
            status: OutboxStatus.PROCESSING,
            attemptCount: count,
            attemptLimit: limit,
            leaseToken: randomUUID(),
            leaseExpiresAt: new Date(finishedAt.getTime() + 30_000),
          }),
        });
        await expect(
          prisma.$transaction((tx) =>
            service.tryRecordFailure(
              event.id,
              event.leaseToken!,
              count,
              limit,
              { ...failure, retryable },
              finishedAt,
              tx,
            ),
          ),
        ).resolves.toBe(true);
        await expect(
          prisma.outboxEvent.findUnique({ where: { id: event.id } }),
        ).resolves.toMatchObject({
          status: expected,
          attemptCount: count,
          attemptLimit: limit,
          leaseToken: null,
          leaseExpiresAt: null,
          lastError: 'network',
          nextAttemptAt:
            expected === OutboxStatus.PENDING
              ? new Date(finishedAt.getTime() + (count === 2 ? 10_000 : 60_000))
              : finishedAt,
        });
      },
    );

    it('rejects a stale failure-recording allowance without modifying the event', async () => {
      const event = await processingEvent();
      await expect(
        prisma.$transaction((tx) =>
          service.tryRecordFailure(
            event.id,
            event.leaseToken!,
            event.attemptCount,
            event.attemptLimit + 1,
            failure,
            finishedAt,
            tx,
          ),
        ),
      ).resolves.toBe(false);
      await expect(
        prisma.outboxEvent.findUnique({ where: { id: event.id } }),
      ).resolves.toEqual(event);
    });

    it.each([
      { attemptCount: 1, delay: 5_000 },
      { attemptCount: 2, delay: 10_000 },
      { attemptCount: 3, delay: 20_000 },
      { attemptCount: 4, delay: 40_000 },
    ])(
      'reschedules retryable failure after attempt $attemptCount without resetting the count',
      async ({ attemptCount, delay }) => {
        const event = await processingEvent(attemptCount);
        await expect(
          prisma.$transaction((tx) =>
            service.tryRecordFailure(
              event.id,
              event.leaseToken!,
              attemptCount,
              event.attemptLimit,
              failure,
              finishedAt,
              tx,
            ),
          ),
        ).resolves.toBe(true);
        await expect(
          prisma.outboxEvent.findUnique({ where: { id: event.id } }),
        ).resolves.toEqual({
          ...event,
          status: OutboxStatus.PENDING,
          nextAttemptAt: new Date(finishedAt.getTime() + delay),
          leaseToken: null,
          leaseExpiresAt: null,
          lastError: 'network',
          updatedAt: expect.any(Date),
        });
      },
    );

    it.each([5, 6])(
      'marks retryable failure terminal at attempt count %s',
      async (attemptCount) => {
        const event = await processingEvent(attemptCount);
        await expect(
          prisma.$transaction((tx) =>
            service.tryRecordFailure(
              event.id,
              event.leaseToken!,
              attemptCount,
              event.attemptLimit,
              failure,
              finishedAt,
              tx,
            ),
          ),
        ).resolves.toBe(true);
        await expect(
          prisma.outboxEvent.findUnique({ where: { id: event.id } }),
        ).resolves.toMatchObject({
          status: OutboxStatus.FAILED,
          attemptCount,
          nextAttemptAt: finishedAt,
          leaseToken: null,
          leaseExpiresAt: null,
          lastError: 'network',
          deliveredAt: null,
        });
      },
    );

    it.each(['http_error', 'invalid_confirmation', 'event_mismatch'] as const)(
      'marks non-retryable %s terminal on the first attempt',
      async (reason) => {
        const event = await processingEvent();
        const result = { ...failure, reason, retryable: false };
        await expect(
          prisma.$transaction((tx) =>
            service.tryRecordFailure(
              event.id,
              event.leaseToken!,
              1,
              event.attemptLimit,
              result,
              finishedAt,
              tx,
            ),
          ),
        ).resolves.toBe(true);
        await expect(
          prisma.outboxEvent.findUnique({ where: { id: event.id } }),
        ).resolves.toMatchObject({
          status: OutboxStatus.FAILED,
          attemptCount: 1,
          nextAttemptAt: finishedAt,
          leaseToken: null,
          leaseExpiresAt: null,
          lastError: reason,
        });
      },
    );

    it.each(['eventId', 'leaseToken', 'attemptCount', 'expiredLease'] as const)(
      'preserves the event when ownership fails on %s',
      async (mismatch) => {
        const event = await processingEvent();
        await expect(
          prisma.$transaction((tx) =>
            service.tryRecordFailure(
              mismatch === 'eventId' ? randomUUID() : event.id,
              mismatch === 'leaseToken' ? randomUUID() : event.leaseToken!,
              mismatch === 'attemptCount' ? 2 : event.attemptCount,
              event.attemptLimit,
              failure,
              mismatch === 'expiredLease' ? event.leaseExpiresAt! : finishedAt,
              tx,
            ),
          ),
        ).resolves.toBe(false);
        await expect(
          prisma.outboxEvent.findUnique({ where: { id: event.id } }),
        ).resolves.toEqual(event);
      },
    );

    it.each([
      OutboxStatus.PENDING,
      OutboxStatus.FAILED,
      OutboxStatus.DELIVERED,
    ])('preserves an event already in %s', async (status) => {
      const event = await prisma.outboxEvent.create({
        data: eventData({
          status,
          attemptCount: 1,
          deliveredAt: status === OutboxStatus.DELIVERED ? startedAt : null,
        }),
      });
      await expect(
        prisma.$transaction((tx) =>
          service.tryRecordFailure(
            event.id,
            randomUUID(),
            1,
            event.attemptLimit,
            failure,
            finishedAt,
            tx,
          ),
        ),
      ).resolves.toBe(false);
      await expect(
        prisma.outboxEvent.findUnique({ where: { id: event.id } }),
      ).resolves.toEqual(event);
    });

    it('allows only one concurrent failure update for the lease', async () => {
      const event = await processingEvent();
      const results = await Promise.all(
        [0, 1].map(() =>
          prisma.$transaction((tx) =>
            service.tryRecordFailure(
              event.id,
              event.leaseToken!,
              1,
              event.attemptLimit,
              failure,
              finishedAt,
              tx,
            ),
          ),
        ),
      );
      expect(results.filter(Boolean)).toHaveLength(1);
      expect(results.filter((result) => !result)).toHaveLength(1);
    });

    it('rolls failure recording back when its caller transaction fails', async () => {
      const event = await processingEvent();
      const error = new Error(
        'Fictional failure-recording transaction failure',
      );
      await expect(
        prisma.$transaction(async (tx) => {
          expect(
            await service.tryRecordFailure(
              event.id,
              event.leaseToken!,
              1,
              event.attemptLimit,
              failure,
              finishedAt,
              tx,
            ),
          ).toBe(true);
          throw error;
        }),
      ).rejects.toBe(error);
      await expect(
        prisma.outboxEvent.findUnique({ where: { id: event.id } }),
      ).resolves.toEqual(event);
    });
  });

  describe('Dispatcher failure transaction', () => {
    const outbox = new OutboxService();
    const failure = {
      status: 'failed',
      httpStatus: 503,
      reason: 'http_error',
      retryable: true,
    } as const;
    async function fixture() {
      const pending = await prisma.outboxEvent.create({
        data: eventData({ nextAttemptAt: startedAt }),
      });
      const event = await prisma.$transaction((tx) =>
        outbox.tryClaimEvent(pending, startedAt, tx),
      );
      const attempt = await prisma.outboxDeliveryAttempt.findUniqueOrThrow({
        where: { leaseToken: event!.leaseToken! },
      });
      return {
        event: event!,
        attempt,
        dispatcher: new OutboxDispatcherService(
          prisma,
          outbox,
          new N8NWebhookClient(null),
        ),
      };
    }

    it.each([true, false])(
      'commits event and attempt failure together when retryable=%s',
      async (retryable) => {
        const { event, attempt, dispatcher } = await fixture();
        await expect(
          dispatcher.failDelivery(
            event.id,
            attempt.leaseToken,
            event.attemptCount,
            event.attemptLimit,
            { ...failure, retryable },
            finishedAt,
          ),
        ).resolves.toBe(true);
        await expect(
          prisma.outboxEvent.findUnique({ where: { id: event.id } }),
        ).resolves.toMatchObject({
          status: retryable ? OutboxStatus.PENDING : OutboxStatus.FAILED,
          leaseToken: null,
          nextAttemptAt: retryable
            ? new Date(finishedAt.getTime() + 5000)
            : finishedAt,
          attemptCount: 1,
          lastError: 'http_error',
        });
        await expect(
          prisma.outboxDeliveryAttempt.findUnique({
            where: { id: attempt.id },
          }),
        ).resolves.toMatchObject({
          status: OutboxAttemptStatus.FAILED,
          httpStatus: 503,
          finishedAt,
          error: 'http_error',
        });
      },
    );

    it('does not change either record after lease expiry', async () => {
      const { event, attempt, dispatcher } = await fixture();
      await expect(
        dispatcher.failDelivery(
          event.id,
          attempt.leaseToken,
          event.attemptCount,
          event.attemptLimit,
          failure,
          event.leaseExpiresAt!,
        ),
      ).resolves.toBe(false);
      await expect(
        prisma.outboxEvent.findUnique({ where: { id: event.id } }),
      ).resolves.toEqual(event);
      await expect(
        prisma.outboxDeliveryAttempt.findUnique({ where: { id: attempt.id } }),
      ).resolves.toEqual(attempt);
    });

    it('rolls event rescheduling back if its active attempt is missing', async () => {
      const { event, attempt, dispatcher } = await fixture();
      await prisma.outboxDeliveryAttempt.delete({ where: { id: attempt.id } });
      await expect(
        dispatcher.failDelivery(
          event.id,
          attempt.leaseToken,
          event.attemptCount,
          event.attemptLimit,
          failure,
          finishedAt,
        ),
      ).rejects.toThrow('Active delivery attempt not found');
      await expect(
        prisma.outboxEvent.findUnique({ where: { id: event.id } }),
      ).resolves.toEqual(event);
    });

    it('allows only one concurrent failure transaction', async () => {
      const { event, attempt, dispatcher } = await fixture();
      const results = await Promise.all(
        [0, 1].map(() =>
          dispatcher.failDelivery(
            event.id,
            attempt.leaseToken,
            event.attemptCount,
            event.attemptLimit,
            failure,
            finishedAt,
          ),
        ),
      );
      expect(results.filter(Boolean)).toHaveLength(1);
      expect(results.filter((result) => !result)).toHaveLength(1);
      await expect(
        prisma.outboxDeliveryAttempt.findUnique({ where: { id: attempt.id } }),
      ).resolves.toMatchObject({ status: OutboxAttemptStatus.FAILED });
    });
  });

  describe('Dispatcher delivery completion transaction', () => {
    const outbox = new OutboxService();
    // Completion must remain possible even if delivery has since been disabled.
    const client = new N8NWebhookClient(null);
    async function fixture() {
      const pending = await prisma.outboxEvent.create({
        data: eventData({ nextAttemptAt: startedAt }),
      });
      const event = await prisma.$transaction((tx) =>
        outbox.tryClaimEvent(pending, startedAt, tx),
      );
      const attempt = await prisma.outboxDeliveryAttempt.findUniqueOrThrow({
        where: { leaseToken: event!.leaseToken! },
      });
      return {
        event: event!,
        attempt,
        dispatcher: new OutboxDispatcherService(prisma, outbox, client),
      };
    }

    it('commits delivery and success together', async () => {
      const { event, attempt, dispatcher } = await fixture();
      await expect(
        dispatcher.completeDelivery(
          event.id,
          attempt.leaseToken,
          201,
          finishedAt,
        ),
      ).resolves.toBe(true);
      await expect(
        prisma.outboxEvent.findUnique({ where: { id: event.id } }),
      ).resolves.toMatchObject({
        status: OutboxStatus.DELIVERED,
        deliveredAt: finishedAt,
        leaseToken: null,
      });
      await expect(
        prisma.outboxDeliveryAttempt.findUnique({ where: { id: attempt.id } }),
      ).resolves.toMatchObject({
        status: OutboxAttemptStatus.SUCCEEDED,
        httpStatus: 201,
        finishedAt,
      });
    });

    it('preserves both records when an expired lease cannot complete', async () => {
      const { event, attempt, dispatcher } = await fixture();
      await expect(
        dispatcher.completeDelivery(
          event.id,
          attempt.leaseToken,
          200,
          event.leaseExpiresAt!,
        ),
      ).resolves.toBe(false);
      await expect(
        prisma.outboxEvent.findUnique({ where: { id: event.id } }),
      ).resolves.toEqual(event);
      await expect(
        prisma.outboxDeliveryAttempt.findUnique({ where: { id: attempt.id } }),
      ).resolves.toEqual(attempt);
    });

    it('rolls delivery back if the active attempt is missing', async () => {
      const { event, attempt, dispatcher } = await fixture();
      await prisma.outboxDeliveryAttempt.delete({ where: { id: attempt.id } });
      await expect(
        dispatcher.completeDelivery(
          event.id,
          attempt.leaseToken,
          200,
          finishedAt,
        ),
      ).rejects.toThrow('Active delivery attempt not found');
      await expect(
        prisma.outboxEvent.findUnique({ where: { id: event.id } }),
      ).resolves.toEqual(event);
    });

    it('allows only one concurrent completion and leaves a consistent pair of records', async () => {
      const { event, attempt, dispatcher } = await fixture();
      const results = await Promise.all(
        [0, 1].map(() =>
          dispatcher.completeDelivery(
            event.id,
            attempt.leaseToken,
            200,
            finishedAt,
          ),
        ),
      );
      expect(results.filter(Boolean)).toHaveLength(1);
      expect(results.filter((value) => !value)).toHaveLength(1);
      await expect(
        prisma.outboxEvent.findUnique({ where: { id: event.id } }),
      ).resolves.toMatchObject({ status: OutboxStatus.DELIVERED });
      await expect(
        prisma.outboxDeliveryAttempt.findUnique({ where: { id: attempt.id } }),
      ).resolves.toMatchObject({ status: OutboxAttemptStatus.SUCCEEDED });
    });
  });

  describe('Successful attempt completion', () => {
    const service = new OutboxService();

    async function activeAttempt() {
      const event = await prisma.outboxEvent.create({
        data: eventData({ nextAttemptAt: startedAt }),
      });
      const claimed = await prisma.$transaction((tx) =>
        service.tryClaimEvent(event, startedAt, tx),
      );
      const attempt = await prisma.outboxDeliveryAttempt.findUniqueOrThrow({
        where: { leaseToken: claimed!.leaseToken! },
      });
      return { event: claimed!, attempt };
    }

    it.each([200, 299])(
      'records HTTP %s, completion time and success on the matching attempt',
      async (httpStatus) => {
        const { event, attempt } = await activeAttempt();
        await prisma.$transaction((tx) =>
          service.finishSuccessfulAttempt(
            event.id,
            attempt.leaseToken,
            httpStatus,
            finishedAt,
            tx,
          ),
        );
        await expect(
          prisma.outboxDeliveryAttempt.findUnique({
            where: { id: attempt.id },
          }),
        ).resolves.toEqual({
          ...attempt,
          status: OutboxAttemptStatus.SUCCEEDED,
          httpStatus,
          finishedAt,
          error: null,
        });
        await expect(
          prisma.outboxEvent.findUnique({ where: { id: event.id } }),
        ).resolves.toEqual(event);
      },
    );

    it.each(['eventId', 'leaseToken'] as const)(
      'rejects a mismatched %s without modifying the attempt',
      async (field) => {
        const { event, attempt } = await activeAttempt();
        await expect(
          prisma.$transaction((tx) =>
            service.finishSuccessfulAttempt(
              field === 'eventId' ? randomUUID() : event.id,
              field === 'leaseToken' ? randomUUID() : attempt.leaseToken,
              200,
              finishedAt,
              tx,
            ),
          ),
        ).rejects.toThrow('Active delivery attempt not found');
        await expect(
          prisma.outboxDeliveryAttempt.findUnique({
            where: { id: attempt.id },
          }),
        ).resolves.toEqual(attempt);
      },
    );

    it('rejects a missing attempt', async () => {
      await expect(
        prisma.$transaction((tx) =>
          service.finishSuccessfulAttempt(
            randomUUID(),
            randomUUID(),
            200,
            finishedAt,
            tx,
          ),
        ),
      ).rejects.toThrow('Active delivery attempt not found');
    });

    it.each([
      OutboxAttemptStatus.SUCCEEDED,
      OutboxAttemptStatus.FAILED,
      OutboxAttemptStatus.LEASE_EXPIRED,
    ])('preserves an attempt already marked %s', async (status) => {
      const { event, attempt } = await activeAttempt();
      const completed = await prisma.outboxDeliveryAttempt.update({
        where: { id: attempt.id },
        data: {
          status,
          finishedAt,
          httpStatus: status === OutboxAttemptStatus.SUCCEEDED ? 201 : null,
          error: 'Fictional historical detail',
        },
      });
      await expect(
        prisma.$transaction((tx) =>
          service.finishSuccessfulAttempt(
            event.id,
            attempt.leaseToken,
            200,
            finishedAt,
            tx,
          ),
        ),
      ).rejects.toThrow('Active delivery attempt not found');
      await expect(
        prisma.outboxDeliveryAttempt.findUnique({ where: { id: attempt.id } }),
      ).resolves.toEqual(completed);
    });

    it('allows only one concurrent completion of an active attempt', async () => {
      const { event, attempt } = await activeAttempt();
      const results = await Promise.allSettled(
        [0, 1].map(() =>
          prisma.$transaction((tx) =>
            service.finishSuccessfulAttempt(
              event.id,
              attempt.leaseToken,
              200,
              finishedAt,
              tx,
            ),
          ),
        ),
      );
      expect(
        results.filter((result) => result.status === 'fulfilled'),
      ).toHaveLength(1);
      expect(
        results.filter((result) => result.status === 'rejected'),
      ).toHaveLength(1);
    });

    it('commits event delivery and attempt success in the caller transaction', async () => {
      const { event, attempt } = await activeAttempt();
      await prisma.$transaction(async (tx) => {
        expect(
          await service.tryMarkDelivered(
            event.id,
            attempt.leaseToken,
            finishedAt,
            tx,
          ),
        ).toBe(true);
        await service.finishSuccessfulAttempt(
          event.id,
          attempt.leaseToken,
          200,
          finishedAt,
          tx,
        );
      });
      await expect(
        prisma.outboxEvent.findUnique({ where: { id: event.id } }),
      ).resolves.toMatchObject({
        status: OutboxStatus.DELIVERED,
        deliveredAt: finishedAt,
      });
      await expect(
        prisma.outboxDeliveryAttempt.findUnique({ where: { id: attempt.id } }),
      ).resolves.toMatchObject({
        status: OutboxAttemptStatus.SUCCEEDED,
        finishedAt,
        httpStatus: 200,
      });
    });

    it('rolls the event delivery update back if its active attempt is missing', async () => {
      const { event, attempt } = await activeAttempt();
      await prisma.outboxDeliveryAttempt.delete({ where: { id: attempt.id } });
      await expect(
        prisma.$transaction(async (tx) => {
          expect(
            await service.tryMarkDelivered(
              event.id,
              attempt.leaseToken,
              finishedAt,
              tx,
            ),
          ).toBe(true);
          await service.finishSuccessfulAttempt(
            event.id,
            attempt.leaseToken,
            200,
            finishedAt,
            tx,
          );
        }),
      ).rejects.toThrow('Active delivery attempt not found');
      await expect(
        prisma.outboxEvent.findUnique({ where: { id: event.id } }),
      ).resolves.toEqual(event);
    });

    it('rolls both completion updates back when the caller fails afterwards', async () => {
      const { event, attempt } = await activeAttempt();
      const failure = new Error('Fictional later transaction failure');
      await expect(
        prisma.$transaction(async (tx) => {
          expect(
            await service.tryMarkDelivered(
              event.id,
              attempt.leaseToken,
              finishedAt,
              tx,
            ),
          ).toBe(true);
          await service.finishSuccessfulAttempt(
            event.id,
            attempt.leaseToken,
            200,
            finishedAt,
            tx,
          );
          throw failure;
        }),
      ).rejects.toBe(failure);
      await expect(
        prisma.outboxEvent.findUnique({ where: { id: event.id } }),
      ).resolves.toEqual(event);
      await expect(
        prisma.outboxDeliveryAttempt.findUnique({ where: { id: attempt.id } }),
      ).resolves.toEqual(attempt);
    });
  });

  describe('Conditional delivery completion', () => {
    const service = new OutboxService();

    async function processingEvent() {
      return prisma.outboxEvent.create({
        data: eventData({
          status: OutboxStatus.PROCESSING,
          leaseToken: randomUUID(),
          leaseExpiresAt: finishedAt,
          attemptCount: 2,
          lastError: 'Fictional previous delivery failure',
        }),
      });
    }

    it('marks delivery, clears the lease and old error, and preserves the event identity and attempt count', async () => {
      const event = await processingEvent();
      await expect(
        prisma.$transaction((tx) =>
          service.tryMarkDelivered(event.id, event.leaseToken!, startedAt, tx),
        ),
      ).resolves.toBe(true);
      const updated = await prisma.outboxEvent.findUniqueOrThrow({
        where: { id: event.id },
      });
      expect(updated).toEqual({
        ...event,
        status: OutboxStatus.DELIVERED,
        deliveredAt: startedAt,
        leaseToken: null,
        leaseExpiresAt: null,
        lastError: null,
        updatedAt: expect.any(Date),
      });
    });

    it.each([-1, 0, 1])(
      'checks the lease expiry boundary at offset %s ms',
      async (offset) => {
        const event = await processingEvent();
        const referenceTime = new Date(finishedAt.getTime() + offset);
        const result = await prisma.$transaction((tx) =>
          service.tryMarkDelivered(
            event.id,
            event.leaseToken!,
            referenceTime,
            tx,
          ),
        );
        expect(result).toBe(offset < 0);
        if (offset >= 0) {
          await expect(
            prisma.outboxEvent.findUnique({ where: { id: event.id } }),
          ).resolves.toEqual(event);
        }
      },
    );

    it('rejects another worker token without changing the event', async () => {
      const event = await processingEvent();
      await expect(
        prisma.$transaction((tx) =>
          service.tryMarkDelivered(event.id, randomUUID(), startedAt, tx),
        ),
      ).resolves.toBe(false);
      await expect(
        prisma.outboxEvent.findUnique({ where: { id: event.id } }),
      ).resolves.toEqual(event);
    });

    it.each([
      OutboxStatus.PENDING,
      OutboxStatus.FAILED,
      OutboxStatus.DELIVERED,
    ])('does not change an event already in %s', async (status) => {
      const event = await prisma.outboxEvent.create({
        data: eventData({
          status,
          deliveredAt: status === OutboxStatus.DELIVERED ? finishedAt : null,
        }),
      });
      await expect(
        prisma.$transaction((tx) =>
          service.tryMarkDelivered(event.id, randomUUID(), startedAt, tx),
        ),
      ).resolves.toBe(false);
      await expect(
        prisma.outboxEvent.findUnique({ where: { id: event.id } }),
      ).resolves.toEqual(event);
    });

    it('returns false for a missing event', async () => {
      await expect(
        prisma.$transaction((tx) =>
          service.tryMarkDelivered(randomUUID(), randomUUID(), startedAt, tx),
        ),
      ).resolves.toBe(false);
    });

    it('allows only one concurrent completion for the same lease', async () => {
      const event = await processingEvent();
      const results = await Promise.all(
        [0, 1].map(() =>
          prisma.$transaction((tx) =>
            service.tryMarkDelivered(
              event.id,
              event.leaseToken!,
              startedAt,
              tx,
            ),
          ),
        ),
      );
      expect(results.filter(Boolean)).toHaveLength(1);
      expect(results.filter((value) => !value)).toHaveLength(1);
    });

    it('rolls delivery completion back when the caller transaction fails', async () => {
      const event = await processingEvent();
      const failure = new Error('Fictional completion transaction failure');
      await expect(
        prisma.$transaction(async (tx) => {
          expect(
            await service.tryMarkDelivered(
              event.id,
              event.leaseToken!,
              startedAt,
              tx,
            ),
          ).toBe(true);
          throw failure;
        }),
      ).rejects.toBe(failure);
      await expect(
        prisma.outboxEvent.findUnique({ where: { id: event.id } }),
      ).resolves.toEqual(event);
    });
  });

  describe('Conditional event ownership', () => {
    const service = new OutboxService();

    it.each([3, 5, 6])(
      'does not claim a due event at its limit of %s',
      async (limit) => {
        const event = await prisma.outboxEvent.create({
          data: eventData({
            nextAttemptAt: startedAt,
            attemptCount: limit,
            attemptLimit: limit,
          }),
        });
        await expect(
          prisma.$transaction((tx) =>
            service.tryClaimEvent(event, startedAt, tx),
          ),
        ).resolves.toBeNull();
        await expect(
          prisma.outboxEvent.findUnique({ where: { id: event.id } }),
        ).resolves.toEqual(event);
        await expect(
          prisma.outboxDeliveryAttempt.count({ where: { eventId: event.id } }),
        ).resolves.toBe(0);
      },
    );

    it('starts the final authorised attempt without resetting the count', async () => {
      const event = await prisma.outboxEvent.create({
        data: eventData({
          nextAttemptAt: startedAt,
          attemptCount: 5,
          attemptLimit: 6,
        }),
      });
      const claimed = await prisma.$transaction((tx) =>
        service.tryClaimEvent(event, startedAt, tx),
      );
      expect(claimed).toMatchObject({
        status: OutboxStatus.PROCESSING,
        attemptCount: 6,
        attemptLimit: 6,
      });
      await expect(
        prisma.outboxDeliveryAttempt.findMany({ where: { eventId: event.id } }),
      ).resolves.toEqual([
        expect.objectContaining({
          attemptNumber: 6,
          leaseToken: claimed!.leaseToken,
        }),
      ]);
    });

    it('rejects a candidate with a stale allowance without creating an attempt', async () => {
      const event = await prisma.outboxEvent.create({
        data: eventData({ nextAttemptAt: startedAt }),
      });
      await expect(
        prisma.$transaction((tx) =>
          service.tryClaimEvent({ ...event, attemptLimit: 6 }, startedAt, tx),
        ),
      ).resolves.toBeNull();
      await expect(
        prisma.outboxEvent.findUnique({ where: { id: event.id } }),
      ).resolves.toEqual(event);
      await expect(
        prisma.outboxDeliveryAttempt.count({ where: { eventId: event.id } }),
      ).resolves.toBe(0);
    });

    it('acquires a due event and records the same lease and attempt number atomically', async () => {
      const event = await prisma.outboxEvent.create({
        data: eventData({ nextAttemptAt: startedAt }),
      });
      const claimed = await prisma.$transaction((tx) =>
        service.tryClaimEvent(event, startedAt, tx),
      );
      expect(claimed).toMatchObject({
        id: event.id,
        claimId,
        payload: { storeId },
        deduplicationKey: event.deduplicationKey,
        status: OutboxStatus.PROCESSING,
        attemptCount: 1,
        leaseToken: expect.any(String),
        leaseExpiresAt: new Date(startedAt.getTime() + 30_000),
      });
      const attempts = await prisma.outboxDeliveryAttempt.findMany({
        where: { eventId: event.id },
      });
      expect(attempts).toHaveLength(1);
      expect(attempts[0]).toMatchObject({
        eventId: event.id,
        attemptNumber: 1,
        leaseToken: claimed!.leaseToken,
        status: OutboxAttemptStatus.STARTED,
        startedAt,
        finishedAt: null,
        httpStatus: null,
      });
    });

    it('does not acquire future work', async () => {
      const event = await prisma.outboxEvent.create({
        data: eventData({ nextAttemptAt: new Date(startedAt.getTime() + 1) }),
      });
      await expect(
        prisma.$transaction((tx) =>
          service.tryClaimEvent(event, startedAt, tx),
        ),
      ).resolves.toBeNull();
      await expect(
        prisma.outboxEvent.findUnique({ where: { id: event.id } }),
      ).resolves.toEqual(event);
      await expect(
        prisma.outboxDeliveryAttempt.count({ where: { eventId: event.id } }),
      ).resolves.toBe(0);
    });

    it.each([
      OutboxStatus.PROCESSING,
      OutboxStatus.DELIVERED,
      OutboxStatus.FAILED,
    ])('does not acquire an event in %s', async (status) => {
      const event = await prisma.outboxEvent.create({
        data: eventData({
          status,
          nextAttemptAt: startedAt,
          leaseToken: status === OutboxStatus.PROCESSING ? randomUUID() : null,
          leaseExpiresAt:
            status === OutboxStatus.PROCESSING ? finishedAt : null,
          deliveredAt: status === OutboxStatus.DELIVERED ? finishedAt : null,
        }),
      });
      await expect(
        prisma.$transaction((tx) =>
          service.tryClaimEvent(event, startedAt, tx),
        ),
      ).resolves.toBeNull();
      await expect(
        prisma.outboxEvent.findUnique({ where: { id: event.id } }),
      ).resolves.toEqual(event);
      await expect(
        prisma.outboxDeliveryAttempt.count({ where: { eventId: event.id } }),
      ).resolves.toBe(0);
    });

    it('returns null for a nonexistent candidate', async () => {
      await expect(
        prisma.$transaction((tx) =>
          service.tryClaimEvent(
            { id: randomUUID(), attemptCount: 0, attemptLimit: 5 },
            startedAt,
            tx,
          ),
        ),
      ).resolves.toBeNull();
    });

    it('rejects a stale attempt counter without modifying the event', async () => {
      const event = await prisma.outboxEvent.create({
        data: eventData({ nextAttemptAt: startedAt, attemptCount: 1 }),
      });
      await expect(
        prisma.$transaction((tx) =>
          service.tryClaimEvent(
            { id: event.id, attemptCount: 0, attemptLimit: event.attemptLimit },
            startedAt,
            tx,
          ),
        ),
      ).resolves.toBeNull();
      await expect(
        prisma.outboxEvent.findUnique({ where: { id: event.id } }),
      ).resolves.toEqual(event);
    });

    it('rechecks the schedule after a candidate was selected', async () => {
      const event = await prisma.outboxEvent.create({
        data: eventData({ nextAttemptAt: startedAt }),
      });
      await prisma.outboxEvent.update({
        where: { id: event.id },
        data: { nextAttemptAt: finishedAt },
      });
      await expect(
        prisma.$transaction((tx) =>
          service.tryClaimEvent(event, startedAt, tx),
        ),
      ).resolves.toBeNull();
      await expect(
        prisma.outboxDeliveryAttempt.count({ where: { eventId: event.id } }),
      ).resolves.toBe(0);
    });

    it('gives only one of two competing transactions ownership and creates one attempt', async () => {
      const event = await prisma.outboxEvent.create({
        data: eventData({ nextAttemptAt: startedAt }),
      });
      const results = await Promise.all([
        prisma.$transaction((tx) =>
          service.tryClaimEvent(event, startedAt, tx),
        ),
        prisma.$transaction((tx) =>
          service.tryClaimEvent(event, startedAt, tx),
        ),
      ]);
      expect(results.filter((result) => result !== null)).toHaveLength(1);
      expect(results.filter((result) => result === null)).toHaveLength(1);
      const winner = results.find((result) => result !== null)!;
      await expect(
        prisma.outboxEvent.findUnique({ where: { id: event.id } }),
      ).resolves.toMatchObject({
        attemptCount: 1,
        leaseToken: winner.leaseToken,
      });
      await expect(
        prisma.outboxDeliveryAttempt.count({ where: { eventId: event.id } }),
      ).resolves.toBe(1);
      await expect(
        prisma.$transaction((tx) =>
          service.tryClaimEvent(event, startedAt, tx),
        ),
      ).resolves.toBeNull();
    });

    it('rejects an old candidate after a retry is scheduled and gives the new attempt a fresh token', async () => {
      const event = await prisma.outboxEvent.create({
        data: eventData({ nextAttemptAt: startedAt }),
      });
      const first = await prisma.$transaction((tx) =>
        service.tryClaimEvent(event, startedAt, tx),
      );
      await prisma.$transaction(async (tx) => {
        await tx.outboxDeliveryAttempt.update({
          where: { leaseToken: first!.leaseToken! },
          data: { status: OutboxAttemptStatus.FAILED, finishedAt },
        });
        await tx.outboxEvent.update({
          where: { id: event.id },
          data: {
            status: OutboxStatus.PENDING,
            leaseToken: null,
            leaseExpiresAt: null,
            nextAttemptAt: finishedAt,
          },
        });
      });
      await expect(
        prisma.$transaction((tx) =>
          service.tryClaimEvent(event, finishedAt, tx),
        ),
      ).resolves.toBeNull();
      const current = await prisma.outboxEvent.findUniqueOrThrow({
        where: { id: event.id },
      });
      const second = await prisma.$transaction((tx) =>
        service.tryClaimEvent(current, finishedAt, tx),
      );
      expect(second).toMatchObject({
        attemptCount: 2,
        status: OutboxStatus.PROCESSING,
      });
      expect(second!.leaseToken).not.toBe(first!.leaseToken);
      const attempts = await prisma.outboxDeliveryAttempt.findMany({
        where: { eventId: event.id },
        orderBy: { attemptNumber: 'asc' },
      });
      expect(attempts.map((attempt) => attempt.attemptNumber)).toEqual([1, 2]);
      expect(attempts.map((attempt) => attempt.status)).toEqual([
        OutboxAttemptStatus.FAILED,
        OutboxAttemptStatus.STARTED,
      ]);
    });

    it('rolls ownership back if recording the attempt violates a database constraint', async () => {
      const event = await prisma.outboxEvent.create({
        data: eventData({ nextAttemptAt: startedAt }),
      });
      const failingPrisma = prisma.$extends({
        query: {
          outboxDeliveryAttempt: {
            create({ args, query }) {
              return query({
                ...args,
                data: { ...args.data, attemptNumber: 0 },
              });
            },
          },
        },
      });
      await expect(
        failingPrisma.$transaction((tx) =>
          service.tryClaimEvent(
            event,
            startedAt,
            tx as unknown as Prisma.TransactionClient,
          ),
        ),
      ).rejects.toThrow(/OutboxDeliveryAttempt_number_positive/);
      await expect(
        prisma.outboxEvent.findUnique({ where: { id: event.id } }),
      ).resolves.toEqual(event);
      await expect(
        prisma.outboxDeliveryAttempt.count({ where: { eventId: event.id } }),
      ).resolves.toBe(0);
    });

    it('rolls ownership and the attempt back if the final event lookup fails', async () => {
      const event = await prisma.outboxEvent.create({
        data: eventData({ nextAttemptAt: startedAt }),
      });
      const failure = new Error('Fictional claimed event lookup failure');
      const failingPrisma = prisma.$extends({
        query: {
          outboxEvent: {
            findUniqueOrThrow() {
              throw failure;
            },
          },
        },
      });
      await expect(
        failingPrisma.$transaction((tx) =>
          service.tryClaimEvent(
            event,
            startedAt,
            tx as unknown as Prisma.TransactionClient,
          ),
        ),
      ).rejects.toBe(failure);
      await expect(
        prisma.outboxEvent.findUnique({ where: { id: event.id } }),
      ).resolves.toEqual(event);
      await expect(
        prisma.outboxDeliveryAttempt.count({ where: { eventId: event.id } }),
      ).resolves.toBe(0);
    });

    it('keeps ownership changes uncommitted until the caller commits and supports caller rollback', async () => {
      const event = await prisma.outboxEvent.create({
        data: eventData({ nextAttemptAt: startedAt }),
      });
      const rollback = new Error('Fictional caller rollback after claiming');
      await expect(
        prisma.$transaction(async (tx) => {
          await expect(
            service.tryClaimEvent(event, startedAt, tx),
          ).resolves.toMatchObject({ status: OutboxStatus.PROCESSING });
          await expect(
            prisma.outboxEvent.findUnique({ where: { id: event.id } }),
          ).resolves.toEqual(event);
          throw rollback;
        }),
      ).rejects.toBe(rollback);
      await expect(
        prisma.outboxEvent.findUnique({ where: { id: event.id } }),
      ).resolves.toEqual(event);
      await expect(
        prisma.outboxDeliveryAttempt.count({ where: { eventId: event.id } }),
      ).resolves.toBe(0);
    });
  });

  describe('Due pending-event selection', () => {
    const service = new OutboxService();

    it.each([3, 5, 6])(
      'excludes exhausted pending events at their limit of %s',
      async (limit) => {
        await prisma.outboxEvent.create({
          data: eventData({
            nextAttemptAt: startedAt,
            attemptCount: limit,
            attemptLimit: limit,
          }),
        });
        await expect(
          service.findNextPendingEvent(startedAt, prisma),
        ).resolves.toBeNull();
      },
    );

    it('skips earlier exhausted work and selects an event with one attempt remaining', async () => {
      const exhausted = await prisma.outboxEvent.create({
        data: eventData({
          nextAttemptAt: new Date(startedAt.getTime() - 1000),
          attemptCount: 5,
          attemptLimit: 5,
        }),
      });
      const eligible = await prisma.outboxEvent.create({
        data: eventData({
          nextAttemptAt: startedAt,
          attemptCount: 5,
          attemptLimit: 6,
        }),
      });
      await expect(
        service.findNextPendingEvent(startedAt, prisma),
      ).resolves.toEqual(eligible);
      await expect(
        prisma.outboxEvent.findUnique({ where: { id: exhausted.id } }),
      ).resolves.toEqual(exhausted);
      await expect(
        prisma.outboxDeliveryAttempt.count({
          where: { eventId: { in: [exhausted.id, eligible.id] } },
        }),
      ).resolves.toBe(0);
    });

    it('returns null when no events are due', async () => {
      await expect(
        service.findNextPendingEvent(startedAt, prisma),
      ).resolves.toBeNull();
    });

    it.each([-1, 0, 1])(
      'uses an inclusive due-time boundary at offset %s milliseconds',
      async (offset) => {
        const event = await prisma.outboxEvent.create({
          data: eventData({
            nextAttemptAt: new Date(startedAt.getTime() + offset),
          }),
        });
        const result = await service.findNextPendingEvent(startedAt, prisma);
        expect(result?.id ?? null).toBe(offset <= 0 ? event.id : null);
      },
    );

    it.each([
      OutboxStatus.PROCESSING,
      OutboxStatus.DELIVERED,
      OutboxStatus.FAILED,
    ])('excludes due events with status %s', async (status) => {
      await prisma.outboxEvent.create({
        data: eventData({
          status,
          nextAttemptAt: startedAt,
          leaseToken: status === OutboxStatus.PROCESSING ? randomUUID() : null,
          leaseExpiresAt:
            status === OutboxStatus.PROCESSING ? finishedAt : null,
          deliveredAt: status === OutboxStatus.DELIVERED ? finishedAt : null,
        }),
      });
      await expect(
        service.findNextPendingEvent(startedAt, prisma),
      ).resolves.toBeNull();
    });

    it('prioritises scheduled due time over event creation time', async () => {
      await prisma.outboxEvent.create({
        data: eventData({
          nextAttemptAt: startedAt,
          createdAt: new Date('2026-01-01T00:00:00Z'),
        }),
      });
      const earlierDue = await prisma.outboxEvent.create({
        data: eventData({
          nextAttemptAt: new Date(startedAt.getTime() - 1),
          createdAt: finishedAt,
        }),
      });
      await expect(
        service.findNextPendingEvent(startedAt, prisma),
      ).resolves.toMatchObject({ id: earlierDue.id });
    });

    it('prioritises older creation time when due times match', async () => {
      const older = await prisma.outboxEvent.create({
        data: eventData({
          id: 'ffffffff-ffff-4fff-8fff-ffffffffffff',
          nextAttemptAt: startedAt,
          createdAt: startedAt,
        }),
      });
      await prisma.outboxEvent.create({
        data: eventData({
          id: '00000000-0000-4000-8000-000000000001',
          nextAttemptAt: startedAt,
          createdAt: finishedAt,
        }),
      });
      await expect(
        service.findNextPendingEvent(startedAt, prisma),
      ).resolves.toMatchObject({ id: older.id });
    });

    it('breaks equal due/creation timestamps deterministically by UUID', async () => {
      await prisma.outboxEvent.create({
        data: eventData({
          id: 'ffffffff-ffff-4fff-8fff-ffffffffffff',
          nextAttemptAt: startedAt,
          createdAt: startedAt,
        }),
      });
      const lowerId = await prisma.outboxEvent.create({
        data: eventData({
          id: '00000000-0000-4000-8000-000000000001',
          nextAttemptAt: startedAt,
          createdAt: startedAt,
        }),
      });
      await expect(
        service.findNextPendingEvent(startedAt, prisma),
      ).resolves.toMatchObject({ id: lowerId.id });
    });

    it('does not acquire a lease, increment attempts, or change the selected event', async () => {
      const event = await prisma.outboxEvent.create({
        data: eventData({ nextAttemptAt: startedAt }),
      });
      await expect(
        service.findNextPendingEvent(startedAt, prisma),
      ).resolves.toEqual(event);
      await expect(
        service.findNextPendingEvent(startedAt, prisma),
      ).resolves.toEqual(event);
      await expect(
        prisma.outboxEvent.findUnique({ where: { id: event.id } }),
      ).resolves.toEqual(event);
      await expect(
        prisma.outboxDeliveryAttempt.count({ where: { eventId: event.id } }),
      ).resolves.toBe(0);
    });

    it('reads uncommitted pending work only through the supplied transaction', async () => {
      const rollback = new Error('Fictional pending selection rollback');
      await expect(
        prisma.$transaction(async (tx) => {
          const event = await tx.outboxEvent.create({
            data: eventData({ nextAttemptAt: startedAt }),
          });
          await expect(
            service.findNextPendingEvent(startedAt, tx),
          ).resolves.toMatchObject({ id: event.id });
          await expect(
            service.findNextPendingEvent(startedAt, prisma),
          ).resolves.toBeNull();
          throw rollback;
        }),
      ).rejects.toBe(rollback);
    });
  });

  describe('Overdue assessment preview processing', () => {
    it('preserves one preview with the stored deadline across concurrent callbacks', async () => {
      const event = await prisma.outboxEvent.create({
        data: eventData({
          eventType: 'assessment.overdue',
          occurredAt: finishedAt,
          payload: { storeId, deadlineAt: startedAt.toISOString() },
        }),
      });
      const service = new NotificationPreviewService(prisma);
      const [first, second] = await Promise.all([
        service.processAssessmentOverdue(event.id),
        service.processAssessmentOverdue(event.id),
      ]);
      expect(second).toEqual(first);
      expect(first).toMatchObject({ eventId: event.id, status: 'processed' });
      const previews = await prisma.notificationPreview.findMany({
        where: { eventId: event.id },
      });
      expect(previews).toEqual([
        expect.objectContaining({
          id: first.notificationId,
          title: 'Assessment overdue',
        }),
      ]);
      expect(previews[0].body).toContain(claimId);
      expect(previews[0].body).toContain(startedAt.toISOString());
      await expect(service.processAssessmentOverdue(event.id)).resolves.toEqual(
        first,
      );
      await expect(
        prisma.notificationPreview.findMany({ where: { eventId: event.id } }),
      ).resolves.toEqual(previews);
    });

    it('rejects a submission event without writing an overdue preview', async () => {
      const event = await prisma.outboxEvent.create({ data: eventData() });
      const service = new NotificationPreviewService(prisma);
      await expect(
        service.processAssessmentOverdue(event.id),
      ).rejects.toMatchObject({ status: 400 });
      await expect(
        prisma.notificationPreview.count({ where: { eventId: event.id } }),
      ).resolves.toBe(0);
    });
  });

  describe('Idempotent notification preview processing', () => {
    it('creates a development preview and returns its validated confirmation without marking the outbox delivered', async () => {
      const event = await prisma.outboxEvent.create({ data: eventData() });
      const confirmation = await new NotificationPreviewService(
        prisma,
      ).processSubmission(event.id);
      expect(deliveryConfirmationSchema.parse(confirmation)).toEqual(
        confirmation,
      );
      const preview = await prisma.notificationPreview.findUniqueOrThrow({
        where: { eventId: event.id },
      });
      expect(confirmation).toEqual({
        eventId: event.id,
        status: 'processed',
        notificationId: preview.id,
      });
      expect(preview.title).toBe('Claim submission acknowledgement');
      expect(preview.body).toContain(claimId);
      expect(preview.body).toContain(storeId);
      expect(preview.body).toContain('Development preview');
      expect(preview.body).toContain('No customer message was sent.');
      await expect(
        prisma.outboxEvent.findUnique({ where: { id: event.id } }),
      ).resolves.toEqual(event);
    });

    it('returns the same preview and confirmation after repeated processing', async () => {
      const event = await prisma.outboxEvent.create({ data: eventData() });
      const service = new NotificationPreviewService(prisma);
      const first = await service.processSubmission(event.id);
      const original = await prisma.notificationPreview.findUniqueOrThrow({
        where: { eventId: event.id },
      });
      await expect(service.processSubmission(event.id)).resolves.toEqual(first);
      await expect(service.processSubmission(event.id)).resolves.toEqual(first);
      await expect(
        prisma.notificationPreview.findMany({ where: { eventId: event.id } }),
      ).resolves.toEqual([original]);
    });

    it('preserves the original saved content when a preview already exists', async () => {
      const event = await prisma.outboxEvent.create({ data: eventData() });
      const original = await prisma.notificationPreview.create({
        data: {
          eventId: event.id,
          title: 'Fictional original title',
          body: 'Fictional original template content.',
        },
      });
      await expect(
        new NotificationPreviewService(prisma).processSubmission(event.id),
      ).resolves.toEqual({
        eventId: event.id,
        status: 'processed',
        notificationId: original.id,
      });
      await expect(
        prisma.notificationPreview.findUnique({ where: { id: original.id } }),
      ).resolves.toEqual(original);
    });

    it('returns one shared notification ID to concurrent callers without duplicate errors', async () => {
      const event = await prisma.outboxEvent.create({ data: eventData() });
      const service = new NotificationPreviewService(prisma);
      const results = await Promise.all(
        Array.from({ length: 5 }, () => service.processSubmission(event.id)),
      );
      expect(
        results.every(
          (result) =>
            result.notificationId === results[0].notificationId &&
            result.eventId === event.id &&
            result.status === 'processed',
        ),
      ).toBe(true);
      await expect(
        prisma.notificationPreview.count({ where: { eventId: event.id } }),
      ).resolves.toBe(1);
    });

    it('uses event identity so different events can have separate previews for the same claim', async () => {
      const first = await prisma.outboxEvent.create({ data: eventData() });
      const second = await prisma.outboxEvent.create({ data: eventData() });
      const service = new NotificationPreviewService(prisma);
      const a = await service.processSubmission(first.id);
      const b = await service.processSubmission(second.id);
      expect(a.notificationId).not.toBe(b.notificationId);
      await expect(
        prisma.notificationPreview.count({ where: { event: { claimId } } }),
      ).resolves.toBe(2);
    });

    it('returns 404 and creates no preview for a nonexistent event', async () => {
      await expect(
        new NotificationPreviewService(prisma).processSubmission(randomUUID()),
      ).rejects.toMatchObject({ status: 404 });
      await expect(
        prisma.notificationPreview.count({ where: { event: { claimId } } }),
      ).resolves.toBe(0);
    });

    it.each([
      { eventType: 'claim.unknown' },
      { schemaVersion: 2 },
      { payload: {} },
    ])(
      'rejects invalid or unsupported stored event %# before creating a preview',
      async (values) => {
        const event = await prisma.outboxEvent.create({
          data: eventData(values),
        });
        await expect(
          new NotificationPreviewService(prisma).processSubmission(event.id),
        ).rejects.toMatchObject({
          status: 400,
          message: 'Invalid automation event',
        });
        await expect(
          prisma.notificationPreview.count({ where: { eventId: event.id } }),
        ).resolves.toBe(0);
      },
    );

    it('rolls back a successful preview insert if the following read fails, and allows a later retry', async () => {
      const event = await prisma.outboxEvent.create({ data: eventData() });
      const failure = new Error('Fictional preview read failure after insert');
      const failingPrisma = prisma.$extends({
        query: {
          notificationPreview: {
            findUniqueOrThrow() {
              throw failure;
            },
          },
        },
      });
      const failingService = new NotificationPreviewService(
        failingPrisma as unknown as PrismaService,
      );
      await expect(failingService.processSubmission(event.id)).rejects.toBe(
        failure,
      );
      await expect(
        prisma.notificationPreview.count({ where: { eventId: event.id } }),
      ).resolves.toBe(0);
      await expect(
        new NotificationPreviewService(prisma).processSubmission(event.id),
      ).resolves.toMatchObject({ eventId: event.id, status: 'processed' });
    });

    it('does not confirm processing when preview insertion fails its content constraint', async () => {
      const event = await prisma.outboxEvent.create({ data: eventData() });
      const failingPrisma = prisma.$extends({
        query: {
          notificationPreview: {
            createMany({ args, query }) {
              const data = Array.isArray(args.data) ? args.data : [args.data];
              return query({
                ...args,
                data: data.map((item) => ({ ...item, title: '' })),
              });
            },
          },
        },
      });
      await expect(
        new NotificationPreviewService(
          failingPrisma as unknown as PrismaService,
        ).processSubmission(event.id),
      ).rejects.toThrow(/NotificationPreview_title_nonblank/);
      await expect(
        prisma.notificationPreview.count({ where: { eventId: event.id } }),
      ).resolves.toBe(0);
    });
  });

  describe('Stored submission event reader', () => {
    it('reads an enqueued event into the message contract without creating a preview', async () => {
      const event = await prisma.$transaction((tx) =>
        new OutboxService().enqueueClaimSubmitted(
          claimId,
          storeId,
          startedAt,
          tx,
        ),
      );
      await expect(
        new NotificationPreviewService(prisma).findSubmissionEvent(event.id),
      ).resolves.toEqual({
        eventId: event.id,
        type: 'claim.submitted',
        schemaVersion: 1,
        occurredAt: startedAt.toISOString(),
        data: { claimId, storeId },
      });
      await expect(
        prisma.notificationPreview.count({ where: { eventId: event.id } }),
      ).resolves.toBe(0);
    });

    it('returns 404 for an event that does not exist', async () => {
      await expect(
        new NotificationPreviewService(prisma).findSubmissionEvent(
          randomUUID(),
        ),
      ).rejects.toMatchObject({
        status: 404,
        message: 'Automation event not found',
      });
    });

    it.each([
      { name: 'missing store reference', values: { payload: {} } },
      {
        name: 'invalid store reference',
        values: { payload: { storeId: 'invalid' } },
      },
      {
        name: 'extra payload fields',
        values: {
          payload: {
            storeId: '33333333-3333-4333-8333-333333333333',
            notes: 'Fictional untrusted extra field',
          },
        },
      },
      { name: 'unsupported type', values: { eventType: 'claim.unknown' } },
      { name: 'unsupported version', values: { schemaVersion: 2 } },
    ])(
      'rejects $name even when the general outbox constraints allow the row',
      async ({ values }) => {
        const event = await prisma.outboxEvent.create({
          data: eventData(values),
        });
        await expect(
          new NotificationPreviewService(prisma).findSubmissionEvent(event.id),
        ).rejects.toMatchObject({
          status: 400,
          message: 'Invalid automation event',
        });
      },
    );

    it('reads uncommitted events only through the supplied transaction', async () => {
      const service = new NotificationPreviewService(prisma);
      const rollback = new Error('Fictional stored event reader rollback');
      await expect(
        prisma.$transaction(async (tx) => {
          const event = await tx.outboxEvent.create({ data: eventData() });
          await expect(
            service.findSubmissionEvent(event.id, tx),
          ).resolves.toMatchObject({ eventId: event.id });
          await expect(
            service.findSubmissionEvent(event.id),
          ).rejects.toMatchObject({ status: 404 });
          throw rollback;
        }),
      ).rejects.toBe(rollback);
    });
  });

  describe('Notification preview storage', () => {
    it('persists content and creation time with a one-to-one event relation', async () => {
      const event = await prisma.outboxEvent.create({ data: eventData() });
      const preview = await prisma.notificationPreview.create({
        data: {
          eventId: event.id,
          title: 'Fictional claim acknowledgement',
          body: 'Fictional first line.\nFictional second line.',
        },
      });
      expect(preview).toMatchObject({
        id: expect.any(String),
        eventId: event.id,
        createdAt: expect.any(Date),
        body: 'Fictional first line.\nFictional second line.',
      });
      await expect(
        prisma.outboxEvent.findUnique({
          where: { id: event.id },
          include: { notificationPreview: true },
        }),
      ).resolves.toMatchObject({ notificationPreview: preview });
      await expect(
        prisma.notificationPreview.findUnique({
          where: { eventId: event.id },
          include: { event: true },
        }),
      ).resolves.toMatchObject({ id: preview.id, event: { claimId } });
    });

    it.each(['title', 'body'] as const)(
      'accepts nonblank %s at its minimum and maximum lengths',
      async (field) => {
        const maximum = field === 'title' ? 200 : 2000;
        for (const length of [1, maximum]) {
          const event = await prisma.outboxEvent.create({ data: eventData() });
          const preview = await prisma.notificationPreview.create({
            data: {
              eventId: event.id,
              title: 'Fictional title',
              body: 'Fictional body',
              [field]: 'A'.repeat(length),
            },
          });
          expect(preview[field]).toHaveLength(length);
        }
      },
    );

    const blankCases = (['title', 'body'] as const).flatMap((field) =>
      ['', ' ', '\t', '\n', '\r\n', ' \t\r\n '].map((value) => ({
        field,
        value,
      })),
    );
    it.each(blankCases)(
      'rejects blank $field content $value on insert and update',
      async ({ field, value }) => {
        const event = await prisma.outboxEvent.create({ data: eventData() });
        const data = {
          eventId: event.id,
          title: 'Fictional title',
          body: 'Fictional body',
        };
        const constraint = new RegExp(`NotificationPreview_${field}_nonblank`);
        await expect(
          prisma.notificationPreview.create({
            data: { ...data, [field]: value },
          }),
        ).rejects.toThrow(constraint);
        const original = await prisma.notificationPreview.create({ data });
        await expect(
          prisma.notificationPreview.update({
            where: { id: original.id },
            data: { [field]: value },
          }),
        ).rejects.toThrow(constraint);
        await expect(
          prisma.notificationPreview.findUnique({ where: { id: original.id } }),
        ).resolves.toEqual(original);
      },
    );

    it.each(['title', 'body'] as const)(
      'rejects oversized %s on insert and update',
      async (field) => {
        const event = await prisma.outboxEvent.create({ data: eventData() });
        const data = {
          eventId: event.id,
          title: 'Fictional title',
          body: 'Fictional body',
        };
        const value = 'A'.repeat(field === 'title' ? 201 : 2001);
        await expect(
          prisma.notificationPreview.create({
            data: { ...data, [field]: value },
          }),
        ).rejects.toMatchObject({ code: 'P2000' });
        const original = await prisma.notificationPreview.create({ data });
        await expect(
          prisma.notificationPreview.update({
            where: { id: original.id },
            data: { [field]: value },
          }),
        ).rejects.toMatchObject({ code: 'P2000' });
        await expect(
          prisma.notificationPreview.findUnique({ where: { id: original.id } }),
        ).resolves.toEqual(original);
      },
    );

    it('preserves surrounding whitespace and Unicode content when text is nonblank', async () => {
      const event = await prisma.outboxEvent.create({ data: eventData() });
      const title = '  Fictional acknowledgement ✓  ';
      const body = '\nFictional message — claim received.\n';
      await expect(
        prisma.notificationPreview.create({
          data: { eventId: event.id, title, body },
        }),
      ).resolves.toMatchObject({ title, body });
    });

    it('allows only one preview per event on inserts and updates', async () => {
      const firstEvent = await prisma.outboxEvent.create({ data: eventData() });
      const secondEvent = await prisma.outboxEvent.create({
        data: eventData(),
      });
      const data = {
        eventId: firstEvent.id,
        title: 'Fictional title',
        body: 'Fictional body',
      };
      const original = await prisma.notificationPreview.create({ data });
      await expect(
        prisma.notificationPreview.create({ data }),
      ).rejects.toMatchObject({ code: 'P2002' });
      const second = await prisma.notificationPreview.create({
        data: { ...data, eventId: secondEvent.id },
      });
      await expect(
        prisma.notificationPreview.update({
          where: { id: second.id },
          data: { eventId: firstEvent.id },
        }),
      ).rejects.toMatchObject({ code: 'P2002' });
      await expect(
        prisma.notificationPreview.findUnique({
          where: { eventId: firstEvent.id },
        }),
      ).resolves.toEqual(original);
    });

    it('enforces uniqueness when two callers concurrently insert a preview for the same event', async () => {
      const event = await prisma.outboxEvent.create({ data: eventData() });
      const data = {
        eventId: event.id,
        title: 'Fictional title',
        body: 'Fictional body',
      };
      const results = await Promise.allSettled([
        prisma.notificationPreview.create({ data }),
        prisma.notificationPreview.create({ data }),
      ]);
      expect(
        results.filter((result) => result.status === 'fulfilled'),
      ).toHaveLength(1);
      const rejected = results.find((result) => result.status === 'rejected');
      expect(rejected).toMatchObject({
        status: 'rejected',
        reason: { code: 'P2002' },
      });
      await expect(
        prisma.notificationPreview.count({ where: { eventId: event.id } }),
      ).resolves.toBe(1);
    });

    it('rejects nonexistent events on inserts and updates and restricts deleting a referenced event', async () => {
      const data = {
        eventId: randomUUID(),
        title: 'Fictional title',
        body: 'Fictional body',
      };
      await expect(
        prisma.notificationPreview.create({ data }),
      ).rejects.toMatchObject({ code: 'P2003' });
      const event = await prisma.outboxEvent.create({ data: eventData() });
      const preview = await prisma.notificationPreview.create({
        data: { ...data, eventId: event.id },
      });
      await expect(
        prisma.notificationPreview.update({
          where: { id: preview.id },
          data: { eventId: randomUUID() },
        }),
      ).rejects.toMatchObject({ code: 'P2003' });
      await expect(
        prisma.outboxEvent.delete({ where: { id: event.id } }),
      ).rejects.toMatchObject({ code: 'P2003' });
      await expect(
        prisma.notificationPreview.findUnique({ where: { id: preview.id } }),
      ).resolves.toEqual(preview);
    });

    it('rolls back preview creation when the caller transaction fails', async () => {
      const event = await prisma.outboxEvent.create({ data: eventData() });
      const rollback = new Error('Fictional preview rollback');
      await expect(
        prisma.$transaction(async (tx) => {
          await tx.notificationPreview.create({
            data: {
              eventId: event.id,
              title: 'Fictional title',
              body: 'Fictional body',
            },
          });
          throw rollback;
        }),
      ).rejects.toBe(rollback);
      await expect(
        prisma.notificationPreview.findUnique({ where: { eventId: event.id } }),
      ).resolves.toBeNull();
    });
  });

  describe('Submission enqueue service', () => {
    it('commits a pending event matching the message contract and preserves the caller timestamp', async () => {
      const event = await prisma.$transaction((tx) =>
        new OutboxService().enqueueClaimSubmitted(
          claimId,
          storeId,
          startedAt,
          tx,
        ),
      );
      await expect(
        prisma.outboxEvent.findUnique({ where: { id: event.id } }),
      ).resolves.toMatchObject({
        claimId,
        eventType: 'claim.submitted',
        schemaVersion: 1,
        payload: { storeId },
        deduplicationKey: `claim.submitted:${claimId}`,
        occurredAt: startedAt,
        status: OutboxStatus.PENDING,
        attemptCount: 0,
        leaseToken: null,
        leaseExpiresAt: null,
        deliveredAt: null,
      });
      expect(
        claimSubmittedEventSchema.parse({
          eventId: event.id,
          type: event.eventType,
          schemaVersion: event.schemaVersion,
          occurredAt: event.occurredAt.toISOString(),
          data: { claimId: event.claimId, storeId },
        }),
      ).toMatchObject({ eventId: event.id, data: { claimId, storeId } });
      await expect(
        prisma.outboxDeliveryAttempt.count({ where: { eventId: event.id } }),
      ).resolves.toBe(0);
    });

    it('rejects a repeated submission event without replacing its identity or payload', async () => {
      const service = new OutboxService();
      const original = await prisma.$transaction((tx) =>
        service.enqueueClaimSubmitted(claimId, storeId, startedAt, tx),
      );
      await expect(
        prisma.$transaction((tx) =>
          service.enqueueClaimSubmitted(claimId, randomUUID(), finishedAt, tx),
        ),
      ).rejects.toMatchObject({ code: 'P2002' });
      await expect(
        prisma.outboxEvent.findMany({ where: { claimId } }),
      ).resolves.toEqual([original]);
    });

    it('leaves commit and rollback under caller control', async () => {
      const rollback = new Error('Fictional caller rollback after enqueue');
      await expect(
        prisma.$transaction(async (tx) => {
          const event = await new OutboxService().enqueueClaimSubmitted(
            claimId,
            storeId,
            startedAt,
            tx,
          );
          await expect(
            tx.outboxEvent.findUnique({ where: { id: event.id } }),
          ).resolves.not.toBeNull();
          await expect(
            prisma.outboxEvent.findUnique({ where: { id: event.id } }),
          ).resolves.toBeNull();
          throw rollback;
        }),
      ).rejects.toBe(rollback);
      await expect(
        prisma.outboxEvent.count({ where: { claimId } }),
      ).resolves.toBe(0);
    });
  });

  it('persists a pending event with defaults, JSON payload, UTC precision, and its claim relation', async () => {
    const event = await prisma.outboxEvent.create({
      data: eventData(),
      include: { claim: true, attempts: true },
    });
    expect(event).toMatchObject({
      id: expect.any(String),
      status: OutboxStatus.PENDING,
      schemaVersion: 1,
      attemptCount: 0,
      payload: { storeId },
      occurredAt: startedAt,
      leaseToken: null,
      leaseExpiresAt: null,
      deliveredAt: null,
      lastError: null,
      claim: { id: claimId },
      attempts: [],
      nextAttemptAt: expect.any(Date),
    });
  });

  it.each(Object.values(OutboxStatus))(
    'accepts a consistent %s event',
    async (status) => {
      await expect(
        prisma.outboxEvent.create({
          data: eventData({
            status,
            leaseToken:
              status === OutboxStatus.PROCESSING ? randomUUID() : null,
            leaseExpiresAt:
              status === OutboxStatus.PROCESSING ? finishedAt : null,
            deliveredAt: status === OutboxStatus.DELIVERED ? finishedAt : null,
          }),
        }),
      ).resolves.toMatchObject({ status });
    },
  );

  const invalidEvents: Array<{
    name: string;
    values: Partial<Prisma.OutboxEventUncheckedCreateInput>;
    constraint: string;
  }> = [
    {
      name: 'zero schema version',
      values: { schemaVersion: 0 },
      constraint: 'schemaVersion_positive',
    },
    {
      name: 'negative schema version',
      values: { schemaVersion: -1 },
      constraint: 'schemaVersion_positive',
    },
    {
      name: 'negative attempt count',
      values: { attemptCount: -1 },
      constraint: 'attemptCount_nonnegative',
    },
    ...[[], 'invalid', 1, true, Prisma.JsonNull].map((payload) => ({
      name: `non-object payload ${JSON.stringify(payload)}`,
      values: { payload },
      constraint: 'payload_object',
    })),
    {
      name: 'processing with no lease',
      values: { status: OutboxStatus.PROCESSING },
      constraint: 'processing_lease',
    },
    {
      name: 'processing with only a token',
      values: { status: OutboxStatus.PROCESSING, leaseToken: randomUUID() },
      constraint: 'processing_lease',
    },
    {
      name: 'processing with only an expiry',
      values: { status: OutboxStatus.PROCESSING, leaseExpiresAt: finishedAt },
      constraint: 'processing_lease',
    },
    {
      name: 'delivered without confirmation time',
      values: { status: OutboxStatus.DELIVERED },
      constraint: 'delivered_timestamp',
    },
    ...[
      OutboxStatus.PENDING,
      OutboxStatus.FAILED,
      OutboxStatus.DELIVERED,
    ].flatMap((status) =>
      [
        { leaseToken: randomUUID() },
        { leaseExpiresAt: finishedAt },
        { leaseToken: randomUUID(), leaseExpiresAt: finishedAt },
      ].map((lease) => ({
        name: `${status} with leftover lease ${Object.keys(lease).join('/')}`,
        values: {
          status,
          ...lease,
          deliveredAt: status === OutboxStatus.DELIVERED ? finishedAt : null,
        },
        constraint: 'processing_lease',
      })),
    ),
    ...[OutboxStatus.PENDING, OutboxStatus.FAILED, OutboxStatus.PROCESSING].map(
      (status) => ({
        name: `${status} with a delivery timestamp`,
        values: {
          status,
          deliveredAt: finishedAt,
          leaseToken: status === OutboxStatus.PROCESSING ? randomUUID() : null,
          leaseExpiresAt:
            status === OutboxStatus.PROCESSING ? finishedAt : null,
        },
        constraint: 'delivered_timestamp',
      }),
    ),
  ];

  it.each(invalidEvents)(
    'rejects $name on insert and update',
    async ({ values, constraint }) => {
      const original = await prisma.outboxEvent.create({ data: eventData() });
      const expected = new RegExp(`OutboxEvent_${constraint}`);
      await expect(
        prisma.outboxEvent.create({ data: eventData(values) }),
      ).rejects.toThrow(expected);
      await expect(
        prisma.outboxEvent.update({ where: { id: original.id }, data: values }),
      ).rejects.toThrow(expected);
      await expect(
        prisma.outboxEvent.findUnique({ where: { id: original.id } }),
      ).resolves.toEqual(original);
    },
  );

  it('prevents duplicate logical events on inserts and updates', async () => {
    const deduplicationKey = `claim.submitted:${claimId}`;
    const original = await prisma.outboxEvent.create({
      data: eventData({ deduplicationKey }),
    });
    await expect(
      prisma.outboxEvent.create({ data: eventData({ deduplicationKey }) }),
    ).rejects.toMatchObject({ code: 'P2002' });
    const another = await prisma.outboxEvent.create({ data: eventData() });
    await expect(
      prisma.outboxEvent.update({
        where: { id: another.id },
        data: { deduplicationKey },
      }),
    ).rejects.toMatchObject({ code: 'P2002' });
    await expect(
      prisma.outboxEvent.findUnique({ where: { id: original.id } }),
    ).resolves.toEqual(original);
  });

  it('rejects nonexistent claim references and prevents deleting a referenced claim', async () => {
    await expect(
      prisma.outboxEvent.create({ data: eventData({ claimId: randomUUID() }) }),
    ).rejects.toMatchObject({ code: 'P2003' });
    const event = await prisma.outboxEvent.create({ data: eventData() });
    await expect(
      prisma.outboxEvent.update({
        where: { id: event.id },
        data: { claimId: randomUUID() },
      }),
    ).rejects.toMatchObject({ code: 'P2003' });
    await expect(
      prisma.claim.delete({ where: { id: claimId } }),
    ).rejects.toMatchObject({ code: 'P2003' });
  });

  it('allows clearing a lease and recording confirmation together without changing event identity', async () => {
    const leaseToken = randomUUID();
    const event = await prisma.outboxEvent.create({
      data: eventData({
        status: OutboxStatus.PROCESSING,
        leaseToken,
        leaseExpiresAt: finishedAt,
        attemptCount: 1,
      }),
    });
    const delivered = await prisma.outboxEvent.update({
      where: { id: event.id },
      data: {
        status: OutboxStatus.DELIVERED,
        leaseToken: null,
        leaseExpiresAt: null,
        deliveredAt: finishedAt,
      },
    });
    expect(delivered).toMatchObject({
      id: event.id,
      deduplicationKey: event.deduplicationKey,
      status: OutboxStatus.DELIVERED,
      deliveredAt: finishedAt,
      leaseToken: null,
      leaseExpiresAt: null,
    });
  });

  it('persists an unfinished attempt with defaults and its event relation', async () => {
    const event = await prisma.outboxEvent.create({ data: eventData() });
    const attempt = await prisma.outboxDeliveryAttempt.create({
      data: attemptData(event.id),
      include: { event: true },
    });
    expect(attempt).toMatchObject({
      attemptNumber: 1,
      status: OutboxAttemptStatus.STARTED,
      startedAt,
      finishedAt: null,
      httpStatus: null,
      error: null,
      event: { id: event.id },
    });
  });

  it.each([
    { status: OutboxAttemptStatus.SUCCEEDED, httpStatus: 200 },
    { status: OutboxAttemptStatus.SUCCEEDED, httpStatus: 299 },
    { status: OutboxAttemptStatus.FAILED, httpStatus: 100 },
    { status: OutboxAttemptStatus.FAILED, httpStatus: 599 },
    { status: OutboxAttemptStatus.FAILED, httpStatus: null },
    { status: OutboxAttemptStatus.LEASE_EXPIRED, httpStatus: null },
  ])(
    'accepts completed $status with HTTP status $httpStatus',
    async ({ status, httpStatus }) => {
      const event = await prisma.outboxEvent.create({ data: eventData() });
      await expect(
        prisma.outboxDeliveryAttempt.create({
          data: attemptData(event.id, { status, httpStatus, finishedAt }),
        }),
      ).resolves.toMatchObject({ status, httpStatus, finishedAt });
    },
  );

  it('accepts a zero-duration completed attempt', async () => {
    const event = await prisma.outboxEvent.create({ data: eventData() });
    await expect(
      prisma.outboxDeliveryAttempt.create({
        data: attemptData(event.id, {
          status: OutboxAttemptStatus.SUCCEEDED,
          httpStatus: 204,
          finishedAt: startedAt,
        }),
      }),
    ).resolves.toMatchObject({ finishedAt: startedAt });
  });

  const invalidAttempts: Array<{
    name: string;
    values: Partial<Prisma.OutboxDeliveryAttemptUncheckedCreateInput>;
    constraint: string;
  }> = [
    ...[0, -1].map((attemptNumber) => ({
      name: `attempt number ${attemptNumber}`,
      values: { attemptNumber },
      constraint: 'number_positive',
    })),
    {
      name: 'unfinished status with a finish time',
      values: { finishedAt },
      constraint: 'finished_timestamp',
    },
    ...[
      OutboxAttemptStatus.SUCCEEDED,
      OutboxAttemptStatus.FAILED,
      OutboxAttemptStatus.LEASE_EXPIRED,
    ].map((status) => ({
      name: `${status} without a finish time`,
      values: {
        status,
        httpStatus: status === OutboxAttemptStatus.SUCCEEDED ? 200 : null,
      },
      constraint: 'finished_timestamp',
    })),
    {
      name: 'finish before start',
      values: {
        status: OutboxAttemptStatus.FAILED,
        finishedAt: new Date(startedAt.getTime() - 1),
      },
      constraint: 'timestamp_order',
    },
    ...[99, 600].map((httpStatus) => ({
      name: `HTTP status ${httpStatus}`,
      values: { status: OutboxAttemptStatus.FAILED, finishedAt, httpStatus },
      constraint: 'http_status_range',
    })),
    ...[null, 199, 300].map((httpStatus) => ({
      name: `success with HTTP status ${httpStatus}`,
      values: { status: OutboxAttemptStatus.SUCCEEDED, finishedAt, httpStatus },
      constraint: 'success_http_status',
    })),
  ];

  it.each(invalidAttempts)(
    'rejects $name on attempt insert and update',
    async ({ values, constraint }) => {
      const event = await prisma.outboxEvent.create({ data: eventData() });
      const original = await prisma.outboxDeliveryAttempt.create({
        data: attemptData(event.id),
      });
      const expected = new RegExp(`OutboxDeliveryAttempt_${constraint}`);
      await expect(
        prisma.outboxDeliveryAttempt.create({
          data: attemptData(event.id, { attemptNumber: 2, ...values }),
        }),
      ).rejects.toThrow(expected);
      await expect(
        prisma.outboxDeliveryAttempt.update({
          where: { id: original.id },
          data: values,
        }),
      ).rejects.toThrow(expected);
      await expect(
        prisma.outboxDeliveryAttempt.findUnique({ where: { id: original.id } }),
      ).resolves.toEqual(original);
    },
  );

  it('prevents duplicate attempt numbers per event while allowing the same number for another event', async () => {
    const first = await prisma.outboxEvent.create({ data: eventData() });
    const second = await prisma.outboxEvent.create({ data: eventData() });
    await prisma.outboxDeliveryAttempt.create({ data: attemptData(first.id) });
    await expect(
      prisma.outboxDeliveryAttempt.create({ data: attemptData(first.id) }),
    ).rejects.toMatchObject({ code: 'P2002' });
    const another = await prisma.outboxDeliveryAttempt.create({
      data: attemptData(first.id, { attemptNumber: 2 }),
    });
    await expect(
      prisma.outboxDeliveryAttempt.update({
        where: { id: another.id },
        data: { attemptNumber: 1 },
      }),
    ).rejects.toMatchObject({ code: 'P2002' });
    await expect(
      prisma.outboxDeliveryAttempt.create({ data: attemptData(second.id) }),
    ).resolves.toMatchObject({ attemptNumber: 1 });
  });

  it('prevents reusing a lease token across attempts on inserts and updates', async () => {
    const event = await prisma.outboxEvent.create({ data: eventData() });
    const first = await prisma.outboxDeliveryAttempt.create({
      data: attemptData(event.id),
    });
    await expect(
      prisma.outboxDeliveryAttempt.create({
        data: attemptData(event.id, {
          attemptNumber: 2,
          leaseToken: first.leaseToken,
        }),
      }),
    ).rejects.toMatchObject({ code: 'P2002' });
    const another = await prisma.outboxDeliveryAttempt.create({
      data: attemptData(event.id, { attemptNumber: 2 }),
    });
    await expect(
      prisma.outboxDeliveryAttempt.update({
        where: { id: another.id },
        data: { leaseToken: first.leaseToken },
      }),
    ).rejects.toMatchObject({ code: 'P2002' });
  });

  it('rejects nonexistent event references and prevents deleting an event with attempts', async () => {
    await expect(
      prisma.outboxDeliveryAttempt.create({ data: attemptData(randomUUID()) }),
    ).rejects.toMatchObject({ code: 'P2003' });
    const event = await prisma.outboxEvent.create({ data: eventData() });
    const attempt = await prisma.outboxDeliveryAttempt.create({
      data: attemptData(event.id),
    });
    await expect(
      prisma.outboxDeliveryAttempt.update({
        where: { id: attempt.id },
        data: { eventId: randomUUID() },
      }),
    ).rejects.toMatchObject({ code: 'P2003' });
    await expect(
      prisma.outboxEvent.delete({ where: { id: event.id } }),
    ).rejects.toMatchObject({ code: 'P2003' });
  });

  it('rolls back event and attempt creation together if the transaction fails', async () => {
    const eventId = randomUUID();
    const rollback = new Error('Fictional outbox rollback');
    await expect(
      prisma.$transaction(async (tx) => {
        await tx.outboxEvent.create({ data: eventData({ id: eventId }) });
        await tx.outboxDeliveryAttempt.create({ data: attemptData(eventId) });
        throw rollback;
      }),
    ).rejects.toBe(rollback);
    await expect(
      prisma.outboxEvent.findUnique({ where: { id: eventId } }),
    ).resolves.toBeNull();
    await expect(
      prisma.outboxDeliveryAttempt.count({ where: { eventId } }),
    ).resolves.toBe(0);
  });
});

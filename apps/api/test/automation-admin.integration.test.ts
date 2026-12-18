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
import { AutomationAdminService } from '../src/automation/automation-admin.service.js';
import { listOutboxEventsSchema } from '../src/automation/list-outbox-events.schema.js';
import type { StaffAccess } from '../src/auth/staff-access.service.js';
import { PrismaService } from '../src/database/prisma.service.js';
import {
  ClaimType,
  OutboxAttemptStatus,
  OutboxStatus,
  StaffRole,
} from '../src/generated/prisma/enums.js';
import type { Prisma } from '../src/generated/prisma/client.js';
import { loadTestDatabaseUrl } from './helpers/test-database.js';

describe('Admin event list with PostgreSQL', () => {
  let prisma: PrismaService;
  let service: AutomationAdminService;
  let storeIds: string[];
  let deviceIds: string[];
  let purchaseIds: string[];
  let claimIds: string[];
  let admin: StaffAccess;
  let expectedFailedIds: string[];
  const createdAt = new Date('2026-12-14T04:00:00Z');
  const newerTime = new Date('2026-12-14T04:00:01Z');

  beforeAll(async () => {
    prisma = new PrismaService(loadTestDatabaseUrl());
    await prisma.$connect();
    service = new AutomationAdminService(prisma);
  });

  beforeEach(async () => {
    storeIds = [randomUUID(), randomUUID()];
    deviceIds = [randomUUID(), randomUUID()];
    purchaseIds = [randomUUID(), randomUUID()];
    claimIds = [randomUUID(), randomUUID()];
    admin = { staffId: randomUUID(), role: StaffRole.ADMIN, storeIds: [] };
    await prisma.store.createMany({
      data: storeIds.map((id) => ({
        id,
        code: `AE-${id.slice(0, 8)}`,
        name: 'Fictional automation store',
      })),
    });
    await prisma.staffProfile.create({
      data: {
        id: admin.staffId,
        authUserId: randomUUID(),
        role: StaffRole.ADMIN,
        displayName: 'Fictional automation admin',
      },
    });
    await prisma.device.createMany({
      data: deviceIds.map((id) => ({
        id,
        serialNumber: `ADMIN-EVENT-${id}`,
        brand: 'Fictional Devices',
        modelName: 'Event list demo',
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
    await prisma.claim.createMany({
      data: claimIds.map((id, index) => ({
        id,
        purchaseRecordId: purchaseIds[index],
        submittedById: admin.staffId,
        type: ClaimType.WARRANTY,
        description: 'Fictional admin event-list fixture',
      })),
    });

    const failedIds = Array.from({ length: 5 }, () => randomUUID()).sort();
    // Make the lowest ID newest, proving creation time precedes the ID tie-break.
    expectedFailedIds = [failedIds[0], ...failedIds.slice(1).reverse()];
    const events: Prisma.OutboxEventCreateManyInput[] = failedIds.map(
      (id, index) => ({
        id,
        claimId: claimIds[index % 2],
        eventType: 'claim.submitted',
        payload: { storeId: storeIds[index % 2] },
        deduplicationKey: `fictional-list:${id}`,
        status: OutboxStatus.FAILED,
        attemptCount: 5,
        lastError: 'network',
        occurredAt: createdAt,
        createdAt: index === 0 ? newerTime : createdAt,
        nextAttemptAt: newerTime,
      }),
    );
    for (const status of [
      OutboxStatus.PENDING,
      OutboxStatus.PROCESSING,
      OutboxStatus.DELIVERED,
    ]) {
      events.push({
        claimId: claimIds[0],
        eventType: 'claim.submitted',
        payload: { storeId: storeIds[0] },
        deduplicationKey: `fictional-list:${randomUUID()}`,
        status,
        occurredAt: createdAt,
        createdAt: newerTime,
        leaseToken: status === OutboxStatus.PROCESSING ? randomUUID() : null,
        leaseExpiresAt: status === OutboxStatus.PROCESSING ? newerTime : null,
        deliveredAt: status === OutboxStatus.DELIVERED ? newerTime : null,
      });
    }
    await prisma.outboxEvent.createMany({ data: events });
  });

  afterEach(async () => {
    // Remove only records owned by this test's two claims.
    await prisma.outboxRetryRequest.deleteMany({
      where: { event: { claimId: { in: claimIds } } },
    });
    await prisma.notificationPreview.deleteMany({
      where: { event: { claimId: { in: claimIds } } },
    });
    await prisma.outboxDeliveryAttempt.deleteMany({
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
    await prisma.staffProfile.deleteMany({ where: { id: admin.staffId } });
    await prisma.store.deleteMany({ where: { id: { in: storeIds } } });
  });

  afterAll(async () => {
    await prisma?.$disconnect();
  });

  describe('Notification preview inbox', () => {
    it('paginates newest first with a stable tie-break and returns the related claim ID', async () => {
      const ids = Array.from({ length: 4 }, () => randomUUID()).sort();
      const previews = ids.map((id, index) => ({
        id,
        eventId: expectedFailedIds[index],
        title: `Fictional preview ${index + 1}`,
        body: 'Fictional claim acknowledgement',
        createdAt: index === 0 ? newerTime : createdAt,
      }));
      await prisma.notificationPreview.createMany({ data: previews });
      const events = await prisma.outboxEvent.findMany({
        where: { id: { in: expectedFailedIds } },
        select: { id: true, claimId: true },
      });
      const claimByEvent = new Map(
        events.map(({ id, claimId }) => [id, claimId]),
      );
      const expected = [0, 3, 2, 1].map((index) => ({
        ...previews[index],
        event: { claimId: claimByEvent.get(previews[index].eventId) },
      }));

      await expect(
        service.listNotificationPreviews({ page: 1, pageSize: 2 }, admin),
      ).resolves.toEqual({
        items: expected.slice(0, 2),
        total: 4,
        page: 1,
        pageSize: 2,
      });
      await expect(
        service.listNotificationPreviews({ page: 2, pageSize: 2 }, admin),
      ).resolves.toEqual({
        items: expected.slice(2),
        total: 4,
        page: 2,
        pageSize: 2,
      });
      await expect(
        service.listNotificationPreviews({ page: 3, pageSize: 2 }, admin),
      ).resolves.toEqual({
        items: [],
        total: 4,
        page: 3,
        pageSize: 2,
      });
    });

    it.each([
      StaffRole.STORE_STAFF,
      StaffRole.WAREHOUSE_STAFF,
      StaffRole.SUPPORT_STAFF,
    ])('denies inbox access to %s', async (role) => {
      await expect(
        service.listNotificationPreviews(
          { page: 1, pageSize: 20 },
          { ...admin, role },
        ),
      ).rejects.toMatchObject({ status: 403 });
    });
  });

  describe('Manual retry transaction', () => {
    it.each([2, 5, 6])(
      'requeues failed attempt %s with exactly one additional allowance and an audit record',
      async (attemptCount) => {
        const eventId = expectedFailedIds[0];
        const previousAttemptLimit = Math.max(5, attemptCount);
        const original = await prisma.outboxEvent.update({
          where: { id: eventId },
          data: { attemptCount, attemptLimit: previousAttemptLimit },
        });
        const before = new Date();
        await expect(
          service.retryEvent(
            eventId,
            { expectedAttemptCount: attemptCount },
            admin,
          ),
        ).resolves.toEqual({
          eventId,
          status: OutboxStatus.PENDING,
          attemptCount,
          attemptLimit: attemptCount + 1,
        });
        const after = new Date();
        const updated = await prisma.outboxEvent.findUniqueOrThrow({
          where: { id: eventId },
        });
        expect(updated).toMatchObject({
          status: OutboxStatus.PENDING,
          attemptCount,
          attemptLimit: attemptCount + 1,
          deduplicationKey: original.deduplicationKey,
          payload: original.payload,
          lastError: original.lastError,
        });
        expect(updated.nextAttemptAt.getTime()).toBeGreaterThanOrEqual(
          before.getTime(),
        );
        expect(updated.nextAttemptAt.getTime()).toBeLessThanOrEqual(
          after.getTime(),
        );
        const records = await prisma.outboxRetryRequest.findMany({
          where: { eventId },
        });
        expect(records).toEqual([
          expect.objectContaining({
            eventId,
            requestedById: admin.staffId,
            attemptCount,
            previousAttemptLimit,
            grantedAttemptLimit: attemptCount + 1,
            createdAt: expect.any(Date),
          }),
        ]);
        await expect(
          prisma.outboxDeliveryAttempt.count({ where: { eventId } }),
        ).resolves.toBe(0);
      },
    );

    it('returns 404 for a missing event without creating an audit record', async () => {
      const eventId = randomUUID();
      await expect(
        service.retryEvent(eventId, { expectedAttemptCount: 5 }, admin),
      ).rejects.toMatchObject({ status: 404 });
      await expect(
        prisma.outboxRetryRequest.count({
          where: { requestedById: admin.staffId },
        }),
      ).resolves.toBe(0);
    });

    it.each([
      OutboxStatus.PENDING,
      OutboxStatus.PROCESSING,
      OutboxStatus.DELIVERED,
    ])('rejects %s even when the expected count matches', async (status) => {
      const original = await prisma.outboxEvent.findFirstOrThrow({
        where: { claimId: { in: claimIds }, status },
      });
      await expect(
        service.retryEvent(
          original.id,
          { expectedAttemptCount: original.attemptCount },
          admin,
        ),
      ).rejects.toMatchObject({ status: 409 });
      await expect(
        prisma.outboxEvent.findUnique({ where: { id: original.id } }),
      ).resolves.toEqual(original);
      await expect(
        prisma.outboxRetryRequest.count({ where: { eventId: original.id } }),
      ).resolves.toBe(0);
    });

    it('rejects a stale expected count even when the event is failed', async () => {
      const eventId = expectedFailedIds[0];
      const original = await prisma.outboxEvent.findUniqueOrThrow({
        where: { id: eventId },
      });
      await expect(
        service.retryEvent(eventId, { expectedAttemptCount: 4 }, admin),
      ).rejects.toMatchObject({ status: 409 });
      await expect(
        prisma.outboxEvent.findUnique({ where: { id: eventId } }),
      ).resolves.toEqual(original);
      await expect(
        prisma.outboxRetryRequest.count({ where: { eventId } }),
      ).resolves.toBe(0);
    });

    it('allows only one concurrent retry and rejects repeating the accepted request', async () => {
      const eventId = expectedFailedIds[0];
      const outcomes = await Promise.allSettled([
        service.retryEvent(eventId, { expectedAttemptCount: 5 }, admin),
        service.retryEvent(eventId, { expectedAttemptCount: 5 }, admin),
      ]);
      expect(
        outcomes.filter((outcome) => outcome.status === 'fulfilled'),
      ).toHaveLength(1);
      expect(
        outcomes.filter((outcome) => outcome.status === 'rejected'),
      ).toEqual([
        expect.objectContaining({
          reason: expect.objectContaining({ status: 409 }),
        }),
      ]);
      await expect(
        service.retryEvent(eventId, { expectedAttemptCount: 5 }, admin),
      ).rejects.toMatchObject({ status: 409 });
      await expect(
        prisma.outboxRetryRequest.count({ where: { eventId } }),
      ).resolves.toBe(1);
      await expect(
        prisma.outboxEvent.findUnique({ where: { id: eventId } }),
      ).resolves.toMatchObject({
        status: OutboxStatus.PENDING,
        attemptCount: 5,
        attemptLimit: 6,
      });
    });

    it('rolls the allowance and requeue back if the audit insert fails', async () => {
      const eventId = expectedFailedIds[0];
      const original = await prisma.outboxEvent.findUniqueOrThrow({
        where: { id: eventId },
      });
      const failure = new Error('Fictional retry audit failure');
      const failingPrisma = prisma.$extends({
        query: {
          outboxRetryRequest: {
            create() {
              throw failure;
            },
          },
        },
      });
      const failingService = new AutomationAdminService(
        failingPrisma as unknown as PrismaService,
      );
      await expect(
        failingService.retryEvent(eventId, { expectedAttemptCount: 5 }, admin),
      ).rejects.toBe(failure);
      await expect(
        prisma.outboxEvent.findUnique({ where: { id: eventId } }),
      ).resolves.toEqual(original);
      await expect(
        prisma.outboxRetryRequest.count({ where: { eventId } }),
      ).resolves.toBe(0);
    });
  });

  describe('Manual retry audit database rules', () => {
    function retryData(
      overrides: Partial<Prisma.OutboxRetryRequestUncheckedCreateInput> = {},
    ): Prisma.OutboxRetryRequestUncheckedCreateInput {
      return {
        eventId: expectedFailedIds[0],
        requestedById: admin.staffId,
        attemptCount: 5,
        previousAttemptLimit: 5,
        grantedAttemptLimit: 6,
        ...overrides,
      };
    }

    it.each([0, 2, 5])(
      'records one extra attempt at count %s with its actor and timestamp',
      async (attemptCount) => {
        const data = retryData({
          attemptCount,
          grantedAttemptLimit: attemptCount + 1,
        });
        const row = await prisma.outboxRetryRequest.create({ data });
        expect(row).toMatchObject(data);
        expect(row.id).toEqual(expect.any(String));
        expect(row.createdAt).toBeInstanceOf(Date);
        await expect(
          prisma.outboxRetryRequest.findUnique({
            where: { id: row.id },
            include: { event: true, requestedBy: true },
          }),
        ).resolves.toMatchObject({
          event: { id: data.eventId },
          requestedBy: { id: admin.staffId },
        });
      },
    );

    it.each([
      {
        values: { attemptCount: -1, grantedAttemptLimit: 0 },
        constraint: 'attemptCount_nonnegative',
      },
      {
        values: {
          attemptCount: 0,
          previousAttemptLimit: 0,
          grantedAttemptLimit: 1,
        },
        constraint: 'previousLimit_valid',
      },
      {
        values: { previousAttemptLimit: 4 },
        constraint: 'previousLimit_valid',
      },
      { values: { grantedAttemptLimit: 5 }, constraint: 'grants_one_attempt' },
      { values: { grantedAttemptLimit: 7 }, constraint: 'grants_one_attempt' },
      {
        values: {
          attemptCount: 2147483647,
          previousAttemptLimit: 2147483647,
          grantedAttemptLimit: 2147483647,
        },
        constraint: 'grants_one_attempt',
      },
    ])(
      'rejects invalid audit values on insert and update: $constraint %#',
      async ({ values, constraint }) => {
        const expected = new RegExp(`OutboxRetryRequest_${constraint}`);
        await expect(
          prisma.outboxRetryRequest.create({ data: retryData(values) }),
        ).rejects.toThrow(expected);
        const original = await prisma.outboxRetryRequest.create({
          data: retryData(),
        });
        await expect(
          prisma.outboxRetryRequest.update({
            where: { id: original.id },
            data: values,
          }),
        ).rejects.toThrow(expected);
        await expect(
          prisma.outboxRetryRequest.findUnique({ where: { id: original.id } }),
        ).resolves.toEqual(original);
      },
    );

    it('allows only one concurrent request record for the same event and attempt count', async () => {
      const outcomes = await Promise.allSettled([
        prisma.outboxRetryRequest.create({ data: retryData() }),
        prisma.outboxRetryRequest.create({ data: retryData() }),
      ]);
      expect(
        outcomes.filter((outcome) => outcome.status === 'fulfilled'),
      ).toHaveLength(1);
      expect(
        outcomes.filter((outcome) => outcome.status === 'rejected'),
      ).toEqual([
        expect.objectContaining({
          reason: expect.objectContaining({ code: 'P2002' }),
        }),
      ]);
      await expect(
        prisma.outboxRetryRequest.count({
          where: { eventId: expectedFailedIds[0] },
        }),
      ).resolves.toBe(1);
    });

    it('permits later attempt counts and independent events without overwriting history', async () => {
      await prisma.outboxRetryRequest.createMany({
        data: [
          retryData(),
          retryData({
            attemptCount: 6,
            previousAttemptLimit: 6,
            grantedAttemptLimit: 7,
          }),
          retryData({ eventId: expectedFailedIds[1] }),
        ],
      });
      await expect(
        prisma.outboxRetryRequest.count({
          where: { eventId: { in: expectedFailedIds } },
        }),
      ).resolves.toBe(3);
    });

    it.each(['eventId', 'requestedById'] as const)(
      'requires an existing %s',
      async (field) => {
        await expect(
          prisma.outboxRetryRequest.create({
            data: retryData({ [field]: randomUUID() }),
          }),
        ).rejects.toMatchObject({ code: 'P2003' });
      },
    );

    it('prevents deletion of the referenced event and staff profile', async () => {
      await prisma.outboxRetryRequest.create({ data: retryData() });
      await expect(
        prisma.outboxEvent.delete({ where: { id: expectedFailedIds[0] } }),
      ).rejects.toMatchObject({ code: 'P2003' });
      // This admin also submitted claims; deleting its retry records is never an implicit cascade.
      await expect(
        prisma.staffProfile.delete({ where: { id: admin.staffId } }),
      ).rejects.toMatchObject({ code: 'P2003' });
      await expect(
        prisma.outboxRetryRequest.count({
          where: { requestedById: admin.staffId },
        }),
      ).resolves.toBe(1);
    });

    it('rolls an audit insert back with its transaction', async () => {
      const failure = new Error('Fictional later retry failure');
      await expect(
        prisma.$transaction(async (tx) => {
          await tx.outboxRetryRequest.create({ data: retryData() });
          throw failure;
        }),
      ).rejects.toBe(failure);
      await expect(
        prisma.outboxRetryRequest.count({
          where: { eventId: expectedFailedIds[0] },
        }),
      ).resolves.toBe(0);
    });
  });

  it('returns only the newest 20 attempts for the requested event while retaining its lifetime count', async () => {
    const eventId = expectedFailedIds[0];
    await prisma.outboxEvent.update({
      where: { id: eventId },
      data: { attemptCount: 25, attemptLimit: 25 },
    });
    await prisma.outboxDeliveryAttempt.createMany({
      data: Array.from({ length: 25 }, (_, index) => ({
        eventId,
        attemptNumber: index + 1,
        leaseToken: randomUUID(),
        status: OutboxAttemptStatus.FAILED,
        startedAt: createdAt,
        finishedAt: newerTime,
        httpStatus: index === 24 ? 503 : null,
        error: index === 24 ? 'http_error' : 'network',
      })),
    });
    await prisma.outboxDeliveryAttempt.create({
      data: {
        eventId: expectedFailedIds[1],
        attemptNumber: 1,
        leaseToken: randomUUID(),
        status: OutboxAttemptStatus.FAILED,
        startedAt: createdAt,
        finishedAt: newerTime,
        error: 'network',
      },
    });

    const result = await service.findEventAttempts(eventId, admin);
    expect(result.eventId).toBe(eventId);
    expect(result.total).toBe(25);
    expect(result.items.map((item) => item.attemptNumber)).toEqual(
      Array.from({ length: 20 }, (_, index) => 25 - index),
    );
    expect(result.items[0]).toEqual({
      id: expect.any(String),
      attemptNumber: 25,
      status: OutboxAttemptStatus.FAILED,
      startedAt: createdAt,
      finishedAt: newerTime,
      httpStatus: 503,
      error: 'http_error',
    });
    expect(result.items[1].httpStatus).toBeNull();
    for (const item of result.items) {
      expect(Object.keys(item).sort()).toEqual(
        [
          'id',
          'attemptNumber',
          'status',
          'startedAt',
          'finishedAt',
          'httpStatus',
          'error',
        ].sort(),
      );
    }
  });

  it('returns an existing event with no attempts and distinguishes a missing event', async () => {
    const event = await prisma.outboxEvent.findFirstOrThrow({
      where: { claimId: { in: claimIds }, status: OutboxStatus.PENDING },
    });
    await expect(service.findEventAttempts(event.id, admin)).resolves.toEqual({
      eventId: event.id,
      total: 0,
      items: [],
    });
    await expect(
      service.findEventAttempts(randomUUID(), admin),
    ).rejects.toMatchObject({ status: 404 });
  });

  it('preserves the nullable fields of an active attempt', async () => {
    const event = await prisma.outboxEvent.findFirstOrThrow({
      where: { claimId: { in: claimIds }, status: OutboxStatus.PROCESSING },
    });
    await prisma.outboxEvent.update({
      where: { id: event.id },
      data: { attemptCount: 1 },
    });
    const attempt = await prisma.outboxDeliveryAttempt.create({
      data: {
        eventId: event.id,
        attemptNumber: 1,
        leaseToken: event.leaseToken!,
        startedAt: createdAt,
      },
    });
    await expect(service.findEventAttempts(event.id, admin)).resolves.toEqual({
      eventId: event.id,
      total: 1,
      items: [
        {
          id: attempt.id,
          attemptNumber: 1,
          status: OutboxAttemptStatus.STARTED,
          startedAt: createdAt,
          finishedAt: null,
          httpStatus: null,
          error: null,
        },
      ],
    });
  });

  it('lists failed events across stores without assignments, with stable ordering and only summary fields', async () => {
    const result = await service.listEvents(
      listOutboxEventsSchema.parse({}),
      admin,
    );
    expect(result.total).toBe(5);
    expect(result.page).toBe(1);
    expect(result.pageSize).toBe(20);
    expect(result.items.map((item) => item.id)).toEqual(expectedFailedIds);
    expect(new Set(result.items.map((item) => item.claimId))).toEqual(
      new Set(claimIds),
    );
    const keys = [
      'id',
      'claimId',
      'eventType',
      'status',
      'attemptCount',
      'lastError',
      'createdAt',
      'nextAttemptAt',
      'deliveredAt',
    ].sort();
    for (const item of result.items) {
      expect(Object.keys(item).sort()).toEqual(keys);
      expect(item.createdAt).toBeInstanceOf(Date);
      expect(item.nextAttemptAt).toBeInstanceOf(Date);
      expect(item.deliveredAt).toBeNull();
    }
  });

  it('returns a later page while retaining the full matching total', async () => {
    const result = await service.listEvents(
      { page: 2, pageSize: 2, status: OutboxStatus.FAILED },
      admin,
    );
    expect(result).toMatchObject({ total: 5, page: 2, pageSize: 2 });
    expect(result.items.map((item) => item.id)).toEqual(
      expectedFailedIds.slice(2, 4),
    );
  });

  it('returns an empty page beyond the last result with an accurate total', async () => {
    await expect(
      service.listEvents(
        { page: 10, pageSize: 2, status: OutboxStatus.FAILED },
        admin,
      ),
    ).resolves.toEqual({ items: [], total: 5, page: 10, pageSize: 2 });
  });

  it.each(Object.values(OutboxStatus))(
    'filters both items and total by %s',
    async (status) => {
      const result = await service.listEvents(
        { page: 1, pageSize: 20, status },
        admin,
      );
      expect(result.total).toBe(status === OutboxStatus.FAILED ? 5 : 1);
      expect(result.items).toHaveLength(result.total);
      expect(result.items.every((item) => item.status === status)).toBe(true);
      if (status === OutboxStatus.DELIVERED)
        expect(result.items[0].deliveredAt).toEqual(newerTime);
    },
  );
});

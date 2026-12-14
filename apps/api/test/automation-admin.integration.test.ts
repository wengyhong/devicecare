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

  it('returns only the newest 20 attempts for the requested event while retaining its lifetime count', async () => {
    const eventId = expectedFailedIds[0];
    await prisma.outboxEvent.update({
      where: { id: eventId },
      data: { attemptCount: 25 },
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

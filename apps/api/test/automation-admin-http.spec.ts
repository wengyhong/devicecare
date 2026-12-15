import 'reflect-metadata';
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  jest,
} from '@jest/globals';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { errors } from 'jose';
import request from 'supertest';
import { AppModule } from '../src/app.module.js';
import { SupabaseTokenService } from '../src/auth/supabase-token.service.js';
import { AutomationAdminController } from '../src/automation/automation-admin.controller.js';
import { AutomationAdminService } from '../src/automation/automation-admin.service.js';
import { PrismaService } from '../src/database/prisma.service.js';
import { OutboxStatus, StaffRole } from '../src/generated/prisma/enums.js';
import type { StaffRequest } from '../src/auth/staff-request.js';

describe('Admin event-list HTTP boundary through AppModule', () => {
  const authUserId = '11111111-1111-4111-8111-111111111111';
  const staffId = '22222222-2222-4222-8222-222222222222';
  const event = {
    id: '33333333-3333-4333-8333-333333333333',
    claimId: '44444444-4444-4444-8444-444444444444',
    eventType: 'claim.submitted',
    status: OutboxStatus.FAILED as OutboxStatus,
    attemptCount: 5,
    lastError: 'network' as string | null,
    createdAt: new Date('2026-12-14T12:00:00+08:00'),
    nextAttemptAt: new Date('2026-12-14T12:01:00+08:00'),
    deliveredAt: null as Date | null,
    // Extra database metadata must never become part of the public response.
    leaseToken: 'fictional-internal-token',
    payload: { internal: 'fictional metadata' },
  };
  const profile = {
    id: staffId,
    role: StaffRole.ADMIN as StaffRole,
    isActive: true,
    assignments: [],
  };
  const verify = jest.fn<SupabaseTokenService['verify']>();
  const findUnique =
    jest.fn<(query: unknown) => Promise<typeof profile | null>>();
  const findMany = jest.fn<(query: unknown) => Promise<(typeof event)[]>>();
  const count = jest.fn<(query: unknown) => Promise<number>>();
  const preview = {
    id: '77777777-7777-4777-8777-777777777777',
    eventId: event.id,
    title: 'Fictional acknowledgement',
    body: 'Fictional claim submitted',
    createdAt: event.createdAt,
    event: { claimId: event.claimId, payload: { internal: true } },
  };
  const findPreviews =
    jest.fn<(query: unknown) => Promise<(typeof preview)[]>>();
  const countPreviews = jest.fn<() => Promise<number>>();
  const attempt = {
    id: '66666666-6666-4666-8666-666666666666',
    attemptNumber: 5,
    status: 'FAILED',
    startedAt: new Date('2026-12-14T12:00:00+08:00'),
    finishedAt: new Date('2026-12-14T12:00:01+08:00') as Date | null,
    httpStatus: 503 as number | null,
    error: 'http_error' as string | null,
    leaseToken: 'fictional-private-lease',
    eventId: event.id,
  };
  const attemptEvent = { id: event.id, attemptCount: 5, attempts: [attempt] };
  const findAttemptEvent =
    jest.fn<(query: unknown) => Promise<typeof attemptEvent | null>>();
  const attemptTx = { outboxEvent: { findUnique: findAttemptEvent } };
  const transaction =
    jest.fn<
      (
        queries:
          Promise<unknown>[] | ((tx: typeof attemptTx) => Promise<unknown>),
        options: unknown,
      ) => Promise<unknown>
    >();
  let app: INestApplication | undefined;

  beforeEach(async () => {
    app = undefined;
    const now = Math.floor(Date.now() / 1000);
    verify.mockReset().mockResolvedValue({
      sub: authUserId,
      session_id: '55555555-5555-4555-8555-555555555555',
      role: 'authenticated',
      is_anonymous: false,
      iat: now,
      exp: now + 300,
    });
    findUnique.mockReset().mockResolvedValue(profile);
    findMany.mockReset().mockResolvedValue([event]);
    count.mockReset().mockResolvedValue(1);
    findPreviews.mockReset().mockResolvedValue([preview]);
    countPreviews.mockReset().mockResolvedValue(7);
    findAttemptEvent.mockReset().mockResolvedValue(attemptEvent);
    transaction
      .mockReset()
      .mockImplementation((queries) =>
        typeof queries === 'function'
          ? queries(attemptTx)
          : Promise.all(queries),
      );
    const module = await Test.createTestingModule({
      imports: [
        AppModule.register(
          'postgresql://127.0.0.1:55433/devicecare_test',
          'https://exampleproject.supabase.co',
          14,
        ),
      ],
    })
      .overrideProvider(PrismaService)
      .useValue({
        staffProfile: { findUnique },
        outboxEvent: { findMany, count },
        notificationPreview: { findMany: findPreviews, count: countPreviews },
        $transaction: transaction,
      })
      .overrideProvider(SupabaseTokenService)
      .useValue({ verify })
      .compile();
    app = module.createNestApplication({ logger: false });
    app.setGlobalPrefix('api');
    await app.init();
  });

  afterEach(async () => {
    await app?.close();
  });

  describe('Notification preview inbox', () => {
    const inbox = () =>
      request(app!.getHttpServer()).get(
        '/api/automation/notification-previews',
      );
    const authenticatedInbox = () =>
      inbox().set('Authorization', 'Bearer fictional-staff-token');

    function expectNoPreviewReads() {
      expect(findPreviews).not.toHaveBeenCalled();
      expect(countPreviews).not.toHaveBeenCalled();
    }

    it('requires authenticated staff access', async () => {
      await inbox().expect(401);
      expectNoPreviewReads();
    });

    it.each([
      StaffRole.STORE_STAFF,
      StaffRole.WAREHOUSE_STAFF,
      StaffRole.SUPPORT_STAFF,
    ])('denies %s before reading previews', async (role) => {
      findUnique.mockResolvedValue({ ...profile, role });
      await authenticatedInbox().expect(403);
      expectNoPreviewReads();
    });

    it.each([{ page: '0' }, { pageSize: '101' }, { status: 'FAILED' }])(
      'rejects invalid inbox queries %#',
      async (query) => {
        await authenticatedInbox().query(query).expect(400);
        expectNoPreviewReads();
      },
    );

    it('uses pagination defaults and returns only explicit fields with a UTC timestamp', async () => {
      const response = await authenticatedInbox().expect(200);
      expect(response.body).toEqual({
        items: [
          {
            id: preview.id,
            eventId: event.id,
            claimId: event.claimId,
            title: preview.title,
            body: preview.body,
            createdAt: '2026-12-14T04:00:00.000Z',
          },
        ],
        total: 7,
        page: 1,
        pageSize: 20,
      });
      expect(findPreviews).toHaveBeenCalledWith(
        expect.objectContaining({ skip: 0, take: 20 }),
      );
    });

    it('applies explicit pagination and preserves the total for an empty page', async () => {
      findPreviews.mockResolvedValue([]);
      const response = await authenticatedInbox()
        .query({ page: '4', pageSize: '3' })
        .expect(200);
      expect(response.body).toEqual({
        items: [],
        total: 7,
        page: 4,
        pageSize: 3,
      });
      expect(findPreviews).toHaveBeenCalledWith(
        expect.objectContaining({ skip: 9, take: 3 }),
      );
    });
  });

  function list() {
    return request(app!.getHttpServer()).get('/api/automation/events');
  }
  function expectNoEventReads() {
    expect(findMany).not.toHaveBeenCalled();
    expect(count).not.toHaveBeenCalled();
    expect(transaction).not.toHaveBeenCalled();
    expect(findAttemptEvent).not.toHaveBeenCalled();
  }

  function attempts(id = event.id) {
    return request(app!.getHttpServer()).get(
      `/api/automation/events/${id}/attempts`,
    );
  }

  it('authenticates attempt requests before UUID validation', async () => {
    await attempts('invalid').expect(401);
    expectNoEventReads();
  });

  it('rejects an invalid attempt event UUID before database reads', async () => {
    await attempts('invalid')
      .set('Authorization', 'Bearer fictional-staff-token')
      .expect(400);
    expectNoEventReads();
  });

  it.each([
    StaffRole.STORE_STAFF,
    StaffRole.WAREHOUSE_STAFF,
    StaffRole.SUPPORT_STAFF,
  ])('denies attempt history to %s before event reads', async (role) => {
    findUnique.mockResolvedValue({ ...profile, role });
    await attempts()
      .set('Authorization', 'Bearer fictional-staff-token')
      .expect(403);
    expectNoEventReads();
  });

  it('returns attempt metadata with UTC dates and no internal lease fields', async () => {
    const response = await attempts()
      .set('Authorization', 'Bearer fictional-staff-token')
      .expect(200);
    expect(response.body).toEqual({
      eventId: event.id,
      total: 5,
      items: [
        {
          id: attempt.id,
          attemptNumber: 5,
          status: 'FAILED',
          startedAt: '2026-12-14T04:00:00.000Z',
          finishedAt: '2026-12-14T04:00:01.000Z',
          httpStatus: 503,
          error: 'http_error',
        },
      ],
    });
    expect(findAttemptEvent).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: event.id } }),
    );
  });

  it('preserves nullable fields for an active attempt', async () => {
    findAttemptEvent.mockResolvedValue({
      ...attemptEvent,
      attempts: [
        {
          ...attempt,
          status: 'STARTED',
          finishedAt: null,
          httpStatus: null,
          error: null,
        },
      ],
    });
    const response = await attempts()
      .set('Authorization', 'Bearer fictional-staff-token')
      .expect(200);
    expect(response.body.items[0]).toMatchObject({
      status: 'STARTED',
      finishedAt: null,
      httpStatus: null,
      error: null,
    });
  });

  it('returns an empty attempt list for an event that has never been attempted', async () => {
    findAttemptEvent.mockResolvedValue({
      ...attemptEvent,
      attemptCount: 0,
      attempts: [],
    });
    const response = await attempts()
      .set('Authorization', 'Bearer fictional-staff-token')
      .expect(200);
    expect(response.body).toEqual({ eventId: event.id, total: 0, items: [] });
  });

  it('returns 404 for a missing automation event', async () => {
    findAttemptEvent.mockResolvedValue(null);
    const response = await attempts()
      .set('Authorization', 'Bearer fictional-staff-token')
      .expect(404);
    expect(response.body.message).toBe('Automation event not found');
  });

  it('hides database details when reading attempts fails', async () => {
    findAttemptEvent.mockRejectedValue(
      new Error('Fictional private database details'),
    );
    const response = await attempts()
      .set('Authorization', 'Bearer fictional-staff-token')
      .expect(500);
    expect(response.body).toEqual({
      statusCode: 500,
      message: 'Internal server error',
    });
  });

  it('authenticates before validating query parameters', async () => {
    await list().query({ page: 'invalid' }).expect(401);
    expect(verify).not.toHaveBeenCalled();
    expect(findUnique).not.toHaveBeenCalled();
    expectNoEventReads();
  });

  it.each(['Basic fictional-token', 'Bearer', 'Bearer one two'])(
    'rejects malformed authorization %s',
    async (authorization) => {
      await list().set('Authorization', authorization).expect(401);
      expect(verify).not.toHaveBeenCalled();
      expectNoEventReads();
    },
  );

  it('returns only explicit fields with UTC dates and nullable delivery time for an active admin', async () => {
    const response = await list()
      .set('Authorization', 'Bearer fictional-staff-token')
      .expect(200);
    expect(response.body).toEqual({
      items: [
        {
          id: event.id,
          claimId: event.claimId,
          eventType: event.eventType,
          status: 'FAILED',
          attemptCount: 5,
          lastError: 'network',
          createdAt: '2026-12-14T04:00:00.000Z',
          nextAttemptAt: '2026-12-14T04:01:00.000Z',
          deliveredAt: null,
        },
      ],
      total: 1,
      page: 1,
      pageSize: 20,
    });
    expect(verify).toHaveBeenCalledWith('fictional-staff-token');
    expect(findUnique).toHaveBeenCalledWith(
      expect.objectContaining({ where: { authUserId } }),
    );
    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { status: OutboxStatus.FAILED },
        skip: 0,
        take: 20,
      }),
    );
    expect(count).toHaveBeenCalledWith({
      where: { status: OutboxStatus.FAILED },
    });
  });

  it('formats delivered events and forwards parsed pagination and status', async () => {
    const deliveredAt = new Date('2026-12-14T12:02:00+08:00');
    findMany.mockResolvedValue([
      {
        ...event,
        status: OutboxStatus.DELIVERED,
        deliveredAt,
        lastError: null,
      },
    ]);
    count.mockResolvedValue(7);
    const response = await list()
      .query({ page: '2', pageSize: '3', status: 'DELIVERED' })
      .set('Authorization', 'Bearer fictional-staff-token')
      .expect(200);
    expect(response.body).toMatchObject({
      total: 7,
      page: 2,
      pageSize: 3,
      items: [
        {
          status: 'DELIVERED',
          deliveredAt: '2026-12-14T04:02:00.000Z',
          lastError: null,
        },
      ],
    });
    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { status: OutboxStatus.DELIVERED },
        skip: 3,
        take: 3,
      }),
    );
    expect(count).toHaveBeenCalledWith({
      where: { status: OutboxStatus.DELIVERED },
    });
  });

  it('preserves pagination metadata for an empty page', async () => {
    findMany.mockResolvedValue([]);
    count.mockResolvedValue(5);
    const response = await list()
      .query({ page: '10' })
      .set('Authorization', 'Bearer fictional-staff-token')
      .expect(200);
    expect(response.body).toEqual({
      items: [],
      total: 5,
      page: 10,
      pageSize: 20,
    });
  });

  it.each([
    StaffRole.STORE_STAFF,
    StaffRole.SUPPORT_STAFF,
    StaffRole.WAREHOUSE_STAFF,
  ])('denies verified %s before event queries', async (role) => {
    findUnique.mockResolvedValue({ ...profile, role });
    await list()
      .set('Authorization', 'Bearer fictional-staff-token')
      .expect(403);
    expectNoEventReads();
  });

  it.each([null, { ...profile, isActive: false }])(
    'denies absent or inactive staff %#',
    async (value) => {
      findUnique.mockResolvedValue(value);
      await list()
        .set('Authorization', 'Bearer fictional-staff-token')
        .expect(403);
      expectNoEventReads();
    },
  );

  it('rejects an expired token before resolving staff', async () => {
    verify.mockRejectedValue(
      new errors.JWTExpired('Fictional private token details', {}),
    );
    const response = await list()
      .set('Authorization', 'Bearer fictional-expired-token')
      .expect(401);
    expect(response.body.message).toBe('Invalid or expired access token');
    expect(findUnique).not.toHaveBeenCalled();
    expectNoEventReads();
  });

  it('does not accept a callback credential as staff authentication', async () => {
    verify.mockRejectedValue(
      new errors.JWSInvalid('Fictional callback credential is not a JWT'),
    );
    await list()
      .set('Authorization', `Bearer ${'a'.repeat(64)}`)
      .expect(401);
    expect(findUnique).not.toHaveBeenCalled();
    expectNoEventReads();
  });

  it('returns 503 if token verification is temporarily unavailable', async () => {
    verify.mockRejectedValue(new errors.JWKSTimeout());
    await list()
      .set('Authorization', 'Bearer fictional-staff-token')
      .expect(503);
    expect(findUnique).not.toHaveBeenCalled();
    expectNoEventReads();
  });

  it.each([
    { page: '0' },
    { page: '1.5' },
    { pageSize: '101' },
    { status: 'failed' },
    { role: 'ADMIN' },
    { staffId: 'fictional-other-staff' },
    { storeId: 'fictional-other-store' },
    { leaseToken: 'fictional-lease' },
  ])(
    'rejects invalid or over-specified query %# before event reads',
    async (query) => {
      const response = await list()
        .query(query)
        .set('Authorization', 'Bearer fictional-staff-token')
        .expect(400);
      expect(response.body.message).toBe('Request validation failed');
      expectNoEventReads();
    },
  );

  it.each(['items', 'count', 'transaction'])(
    'returns a generic 500 for %s failures',
    async (stage) => {
      const failure = new Error('Fictional private database details');
      if (stage === 'items') findMany.mockRejectedValue(failure);
      else if (stage === 'count') count.mockRejectedValue(failure);
      else transaction.mockRejectedValue(failure);
      const response = await list()
        .set('Authorization', 'Bearer fictional-staff-token')
        .expect(500);
      expect(response.body).toEqual({
        statusCode: 500,
        message: 'Internal server error',
      });
    },
  );
});

describe('Admin event-list defensive controller check', () => {
  it('rejects attempt requests without verified staff before calling the service', async () => {
    const findEventAttempts =
      jest.fn<AutomationAdminService['findEventAttempts']>();
    const controller = new AutomationAdminController({
      findEventAttempts,
    } as unknown as AutomationAdminService);
    await expect(
      controller.findEventAttempts(
        '11111111-1111-4111-8111-111111111111',
        {} as StaffRequest,
      ),
    ).rejects.toMatchObject({ status: 401 });
    expect(findEventAttempts).not.toHaveBeenCalled();
  });
  it('rejects an absent verified staff context before calling the service', async () => {
    const listEvents = jest.fn<AutomationAdminService['listEvents']>();
    const controller = new AutomationAdminController({
      listEvents,
    } as unknown as AutomationAdminService);
    await expect(
      controller.listEvents(
        { page: 1, pageSize: 20, status: OutboxStatus.FAILED },
        {} as StaffRequest,
      ),
    ).rejects.toMatchObject({ status: 401 });
    expect(listEvents).not.toHaveBeenCalled();
  });
});

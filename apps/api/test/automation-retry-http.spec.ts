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
import { PrismaService } from '../src/database/prisma.service.js';
import { OutboxStatus, StaffRole } from '../src/generated/prisma/enums.js';
import { AutomationAdminController } from '../src/automation/automation-admin.controller.js';
import type { AutomationAdminService } from '../src/automation/automation-admin.service.js';
import type { StaffRequest } from '../src/auth/staff-request.js';

describe('Manual retry HTTP boundary through AppModule', () => {
  const eventId = '11111111-1111-4111-8111-111111111111';
  const staffId = '22222222-2222-4222-8222-222222222222';
  const profile = {
    id: staffId,
    role: StaffRole.ADMIN as StaffRole,
    isActive: true,
    assignments: [],
  };
  const event = {
    id: eventId,
    status: OutboxStatus.FAILED as OutboxStatus,
    attemptCount: 5,
    attemptLimit: 5,
  };
  const verify = jest.fn<SupabaseTokenService['verify']>();
  const findStaff =
    jest.fn<(query: unknown) => Promise<typeof profile | null>>();
  const findEvent = jest.fn<(query: unknown) => Promise<typeof event | null>>();
  const updateMany = jest.fn<(query: unknown) => Promise<{ count: number }>>();
  const createAudit = jest.fn<(query: unknown) => Promise<unknown>>();
  const tx = {
    outboxEvent: { findUnique: findEvent, updateMany },
    outboxRetryRequest: { create: createAudit },
  };
  const transaction =
    jest.fn<
      (
        callback: (client: typeof tx) => Promise<unknown>,
        options: unknown,
      ) => Promise<unknown>
    >();
  let app: INestApplication | undefined;

  beforeEach(async () => {
    const now = Math.floor(Date.now() / 1000);
    verify.mockReset().mockResolvedValue({
      sub: '33333333-3333-4333-8333-333333333333',
      session_id: '44444444-4444-4444-8444-444444444444',
      role: 'authenticated',
      is_anonymous: false,
      iat: now,
      exp: now + 300,
    });
    findStaff.mockReset().mockResolvedValue(profile);
    findEvent.mockReset().mockResolvedValue(event);
    updateMany.mockReset().mockResolvedValue({ count: 1 });
    createAudit.mockReset().mockResolvedValue({});
    transaction.mockReset().mockImplementation((callback) => callback(tx));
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
        staffProfile: { findUnique: findStaff },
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
  const retry = (id = eventId) =>
    request(app!.getHttpServer()).post(`/api/automation/events/${id}/retry`);
  function expectNoRetry() {
    expect(transaction).not.toHaveBeenCalled();
    expect(findEvent).not.toHaveBeenCalled();
    expect(updateMany).not.toHaveBeenCalled();
    expect(createAudit).not.toHaveBeenCalled();
  }

  it('requires authentication before validating the UUID or body', async () => {
    await retry('invalid').send({}).expect(401);
    expectNoRetry();
  });
  it('rejects an expired token before resolving staff or retrying', async () => {
    verify.mockRejectedValue(
      new errors.JWTExpired('Fictional expired token', {}),
    );
    await retry()
      .set('Authorization', 'Bearer fictional-token')
      .send({ expectedAttemptCount: 5 })
      .expect(401);
    expect(findStaff).not.toHaveBeenCalled();
    expectNoRetry();
  });
  it.each([
    StaffRole.STORE_STAFF,
    StaffRole.WAREHOUSE_STAFF,
    StaffRole.SUPPORT_STAFF,
  ])('denies active %s before accessing outbox data', async (role) => {
    findStaff.mockResolvedValue({ ...profile, role });
    await retry()
      .set('Authorization', 'Bearer fictional-token')
      .send({ expectedAttemptCount: 5 })
      .expect(403);
    expectNoRetry();
  });
  it.each([null, { ...profile, isActive: false }])(
    'denies absent or inactive staff %#',
    async (value) => {
      findStaff.mockResolvedValue(value);
      await retry()
        .set('Authorization', 'Bearer fictional-token')
        .send({ expectedAttemptCount: 5 })
        .expect(403);
      expectNoRetry();
    },
  );
  it('validates the UUID before retrying', async () => {
    await retry('invalid')
      .set('Authorization', 'Bearer fictional-token')
      .send({ expectedAttemptCount: 5 })
      .expect(400);
    expectNoRetry();
  });
  it.each([
    {},
    { expectedAttemptCount: -1 },
    { expectedAttemptCount: 1.5 },
    { expectedAttemptCount: '5' },
    { expectedAttemptCount: 2147483647 },
    { expectedAttemptCount: 5, requestedById: 'fictional-other-staff' },
    { expectedAttemptCount: 5, attemptLimit: 100 },
  ])(
    'rejects invalid or over-specified bodies %# before the transaction',
    async (body) => {
      await retry()
        .set('Authorization', 'Bearer fictional-token')
        .send(body)
        .expect(400);
      expectNoRetry();
    },
  );
  it('returns HTTP 200 for a requeue and records the verified actor', async () => {
    const response = await retry()
      .set('Authorization', 'Bearer fictional-token')
      .send({ expectedAttemptCount: 5 })
      .expect(200);
    expect(response.body).toEqual({
      eventId,
      status: 'PENDING',
      attemptCount: 5,
      attemptLimit: 6,
    });
    expect(verify).toHaveBeenCalledWith('fictional-token');
    expect(createAudit).toHaveBeenCalledWith({
      data: {
        eventId,
        requestedById: staffId,
        attemptCount: 5,
        previousAttemptLimit: 5,
        grantedAttemptLimit: 6,
      },
    });
    expect(updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          id: eventId,
          status: 'FAILED',
          attemptCount: 5,
          attemptLimit: 5,
        },
      }),
    );
  });
  it('returns 404 for a missing event without writing', async () => {
    findEvent.mockResolvedValue(null);
    await retry()
      .set('Authorization', 'Bearer fictional-token')
      .send({ expectedAttemptCount: 5 })
      .expect(404);
    expect(updateMany).not.toHaveBeenCalled();
    expect(createAudit).not.toHaveBeenCalled();
  });
  it.each(['stale_count', 'ineligible_status', 'lost_update'])(
    'returns 409 for %s without creating an audit',
    async (reason) => {
      if (reason === 'stale_count')
        findEvent.mockResolvedValue({ ...event, attemptCount: 4 });
      else if (reason === 'ineligible_status')
        findEvent.mockResolvedValue({ ...event, status: OutboxStatus.PENDING });
      else updateMany.mockResolvedValue({ count: 0 });
      await retry()
        .set('Authorization', 'Bearer fictional-token')
        .send({ expectedAttemptCount: 5 })
        .expect(409);
      expect(createAudit).not.toHaveBeenCalled();
    },
  );
  it.each(['read', 'update', 'audit', 'transaction'])(
    'hides private details for %s failures',
    async (stage) => {
      const failure = new Error('Fictional private database details');
      if (stage === 'read') findEvent.mockRejectedValue(failure);
      else if (stage === 'update') updateMany.mockRejectedValue(failure);
      else if (stage === 'audit') createAudit.mockRejectedValue(failure);
      else transaction.mockRejectedValue(failure);
      const response = await retry()
        .set('Authorization', 'Bearer fictional-token')
        .send({ expectedAttemptCount: 5 })
        .expect(500);
      expect(response.body).toEqual({
        statusCode: 500,
        message: 'Internal server error',
      });
    },
  );
});

it('rejects direct controller calls without verified staff', async () => {
  const retryEvent = jest.fn<AutomationAdminService['retryEvent']>();
  const controller = new AutomationAdminController({
    retryEvent,
  } as unknown as AutomationAdminService);
  await expect(
    controller.retryEvent(
      'fictional-event',
      { expectedAttemptCount: 5 },
      {} as StaffRequest,
    ),
  ).rejects.toMatchObject({ status: 401 });
  expect(retryEvent).not.toHaveBeenCalled();
});

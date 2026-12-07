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
import { PrismaService } from '../src/database/prisma.service.js';
import { SupabaseTokenService } from '../src/auth/supabase-token.service.js';
import type { SupabaseTokenClaims } from '../src/auth/supabase-token.schema.js';
import {
  ClaimHistoryAction,
  ClaimStatus,
  StaffRole,
} from '../src/generated/prisma/enums.js';

describe('GET /api/claims/:id/history', () => {
  const id = '11111111-1111-4111-8111-111111111111';
  const staffId = '22222222-2222-4222-8222-222222222222';
  const storeId = '33333333-3333-4333-8333-333333333333';
  const profile = {
    id: staffId,
    role: StaffRole.STORE_STAFF as StaffRole,
    isActive: true,
    assignments: [{ storeId }],
  };
  const history = [
    {
      id: '44444444-4444-4444-8444-444444444444',
      claimVersion: 1,
      action: ClaimHistoryAction.CLAIM_SUBMITTED,
      fromStatus: null,
      toStatus: ClaimStatus.SUBMITTED,
      actor: { id: staffId, displayName: 'Fictional Staff' },
      createdAt: new Date('2026-12-04T04:00:00.000Z'),
      changes: {
        policyVersion: 'v1',
        details: { enabled: true, count: 1 },
        labels: ['fictional'],
        previous: null,
      },
    },
  ];
  const now = Math.floor(Date.now() / 1000);
  const claims: SupabaseTokenClaims = {
    sub: '55555555-5555-4555-8555-555555555555',
    session_id: '66666666-6666-4666-8666-666666666666',
    role: 'authenticated',
    is_anonymous: false,
    iat: now,
    exp: now + 300,
  };
  const verify = jest.fn<(token: string) => Promise<SupabaseTokenClaims>>();
  const findStaff =
    jest.fn<(query: unknown) => Promise<typeof profile | null>>();
  const findFirst =
    jest.fn<(query: unknown) => Promise<{ history: typeof history } | null>>();
  let app: INestApplication | undefined;
  beforeEach(async () => {
    app = undefined;
    verify.mockReset().mockResolvedValue(claims);
    findStaff.mockReset().mockResolvedValue(profile);
    findFirst.mockReset().mockResolvedValue({ history });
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
        claim: { findFirst },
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
  function get(claimId = id) {
    return request(app!.getHttpServer()).get(`/api/claims/${claimId}/history`);
  }

  it('returns audit fields, actor labels, JSON changes and UTC timestamps', async () => {
    const response = await get()
      .set('Authorization', 'Bearer fictional-token')
      .expect(200);
    expect(response.body).toEqual([
      { ...history[0], createdAt: '2026-12-04T04:00:00.000Z' },
    ]);
    expect(verify).toHaveBeenCalledWith('fictional-token');
    expect(findStaff).toHaveBeenCalledWith(
      expect.objectContaining({ where: { authUserId: claims.sub } }),
    );
    expect(findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          AND: [{ purchaseRecord: { storeId: { in: [storeId] } } }, { id }],
        },
      }),
    );
  });
  it('returns an empty array for an authorised claim without events', async () => {
    findFirst.mockResolvedValue({ history: [] });
    const response = await get()
      .set('Authorization', 'Bearer fictional-token')
      .expect(200);
    expect(response.body).toEqual([]);
  });
  it('authenticates before UUID validation', async () => {
    await get('invalid').expect(401);
    expect(verify).not.toHaveBeenCalled();
    expect(findFirst).not.toHaveBeenCalled();
  });
  it('rejects a malformed UUID before querying history', async () => {
    await get('invalid')
      .set('Authorization', 'Bearer fictional-token')
      .expect(400);
    expect(findFirst).not.toHaveBeenCalled();
  });
  it('rejects expired tokens before staff or history queries', async () => {
    verify.mockRejectedValue(new errors.JWTExpired('Fictional expiry', {}));
    await get().set('Authorization', 'Bearer fictional-token').expect(401);
    expect(findStaff).not.toHaveBeenCalled();
    expect(findFirst).not.toHaveBeenCalled();
  });
  it('returns 503 when signing keys are unavailable', async () => {
    verify.mockRejectedValue(new errors.JWKSTimeout());
    await get().set('Authorization', 'Bearer fictional-token').expect(503);
    expect(findFirst).not.toHaveBeenCalled();
  });
  it.each([
    { name: 'missing', value: null },
    { name: 'inactive', value: { ...profile, isActive: false } },
  ])('denies $name profiles', async ({ value }) => {
    findStaff.mockResolvedValue(value);
    await get().set('Authorization', 'Bearer fictional-token').expect(403);
    expect(findFirst).not.toHaveBeenCalled();
  });
  it.each([
    { role: StaffRole.ADMIN, scope: {} },
    {
      role: StaffRole.SUPPORT_STAFF,
      scope: { purchaseRecord: { storeId: { in: [storeId] } } },
    },
    { role: StaffRole.WAREHOUSE_STAFF, scope: { assignedAssessorId: staffId } },
  ])('uses server-owned $role scope', async ({ role, scope }) => {
    findStaff.mockResolvedValue({ ...profile, role });
    await get()
      .query({ role: 'ADMIN', storeId: 'forged' })
      .set('Authorization', 'Bearer fictional-token')
      .expect(200);
    expect(findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { AND: [scope, { id }] } }),
    );
  });
  it('returns generic 404 for a missing or inaccessible claim', async () => {
    findFirst.mockResolvedValue(null);
    const response = await get()
      .set('Authorization', 'Bearer fictional-token')
      .expect(404);
    expect(response.body).toEqual({
      statusCode: 404,
      error: 'Not Found',
      message: 'Claim not found',
    });
  });
  it.each(['profile', 'history'])(
    'hides private %s database failures',
    async (stage) => {
      const failure = new Error('Fictional private details');
      if (stage === 'profile') findStaff.mockRejectedValue(failure);
      else findFirst.mockRejectedValue(failure);
      const response = await get()
        .set('Authorization', 'Bearer fictional-token')
        .expect(500);
      expect(response.body).toEqual({
        statusCode: 500,
        message: 'Internal server error',
      });
    },
  );
});

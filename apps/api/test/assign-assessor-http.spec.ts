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
import { ClaimsController } from '../src/claims/claims.controller.js';
import type { StaffRequest } from '../src/auth/staff-request.js';
import { PrismaService } from '../src/database/prisma.service.js';
import { SupabaseTokenService } from '../src/auth/supabase-token.service.js';
import type { SupabaseTokenClaims } from '../src/auth/supabase-token.schema.js';
import { ClaimStatus, StaffRole } from '../src/generated/prisma/enums.js';

describe('PATCH /api/claims/:id/assessor', () => {
  const id = '11111111-1111-4111-8111-111111111111';
  const assessorId = '22222222-2222-4222-8222-222222222222';
  const staffId = '33333333-3333-4333-8333-333333333333';
  const input = { assessorId, expectedVersion: 1 };
  const profile = {
    id: staffId,
    role: StaffRole.ADMIN as StaffRole,
    isActive: true,
    assignments: [],
  };
  const claim = {
    id,
    version: 1,
    status: ClaimStatus.SUBMITTED as ClaimStatus,
    assignedAssessorId: null as string | null,
  };
  const now = Math.floor(Date.now() / 1000);
  const claims: SupabaseTokenClaims = {
    sub: '44444444-4444-4444-8444-444444444444',
    session_id: '55555555-5555-4555-8555-555555555555',
    role: 'authenticated',
    is_anonymous: false,
    iat: now,
    exp: now + 300,
  };
  const verify = jest.fn<(token: string) => Promise<SupabaseTokenClaims>>();
  const findStaff =
    jest.fn<(query: unknown) => Promise<typeof profile | null>>();
  const findClaim = jest.fn<(query: unknown) => Promise<typeof claim | null>>();
  const findAssessor =
    jest.fn<
      (query: unknown) => Promise<{ id: string; displayName: string } | null>
    >();
  const updateMany = jest.fn<(query: unknown) => Promise<{ count: number }>>();
  const createHistory = jest.fn<(query: unknown) => Promise<unknown>>();
  const tx = {
    claim: { findUnique: findClaim, updateMany },
    staffProfile: { findFirst: findAssessor },
    claimHistory: { create: createHistory },
  };
  const transaction =
    jest.fn<
      (callback: (client: typeof tx) => Promise<unknown>) => Promise<unknown>
    >();
  let app: INestApplication | undefined;

  beforeEach(async () => {
    app = undefined;
    verify.mockReset().mockResolvedValue(claims);
    findStaff.mockReset().mockResolvedValue(profile);
    findClaim.mockReset().mockResolvedValue({ ...claim });
    findAssessor.mockReset().mockResolvedValue({
      id: assessorId,
      displayName: 'Fictional Warehouse Staff',
    });
    updateMany.mockReset().mockResolvedValue({ count: 1 });
    createHistory.mockReset().mockResolvedValue({});
    transaction
      .mockReset()
      .mockImplementation(async (callback) => callback(tx));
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
  function patch(claimId = id) {
    return request(app!.getHttpServer()).patch(
      `/api/claims/${claimId}/assessor`,
    );
  }

  it('returns only the assignment contract with 200 and records the server-resolved actor', async () => {
    const response = await patch()
      .set('Authorization', 'Bearer fictional-token')
      .send(input)
      .expect(200);
    expect(response.body).toEqual({
      id,
      status: ClaimStatus.SUBMITTED,
      version: 2,
      assignedAssessorId: assessorId,
    });
    expect(verify).toHaveBeenCalledWith('fictional-token');
    expect(findStaff).toHaveBeenCalledWith(
      expect.objectContaining({ where: { authUserId: claims.sub } }),
    );
    expect(createHistory).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          claimId: id,
          actorId: staffId,
          claimVersion: 2,
        }),
      }),
    );
  });

  it('returns 200 without writes for an unchanged assignment', async () => {
    findClaim.mockResolvedValue({ ...claim, assignedAssessorId: assessorId });
    const response = await patch()
      .set('Authorization', 'Bearer fictional-token')
      .send(input)
      .expect(200);
    expect(response.body).toEqual({
      id,
      status: ClaimStatus.SUBMITTED,
      version: 1,
      assignedAssessorId: assessorId,
    });
    expect(updateMany).not.toHaveBeenCalled();
    expect(createHistory).not.toHaveBeenCalled();
  });

  it('authenticates before validating the UUID or body', async () => {
    await patch('invalid').send({}).expect(401);
    expect(verify).not.toHaveBeenCalled();
    expect(transaction).not.toHaveBeenCalled();
  });

  it('rejects an expired token before profile lookup', async () => {
    verify.mockRejectedValue(new errors.JWTExpired('Fictional expiry', {}));
    await patch()
      .set('Authorization', 'Bearer fictional-token')
      .send(input)
      .expect(401);
    expect(findStaff).not.toHaveBeenCalled();
    expect(transaction).not.toHaveBeenCalled();
  });

  it('returns 503 when signing keys cannot be loaded', async () => {
    verify.mockRejectedValue(new errors.JWKSTimeout());
    await patch()
      .set('Authorization', 'Bearer fictional-token')
      .send(input)
      .expect(503);
    expect(transaction).not.toHaveBeenCalled();
  });

  it.each([null, { ...profile, isActive: false }])(
    'rejects missing or inactive staff profiles: %j',
    async (value) => {
      findStaff.mockResolvedValue(value);
      await patch()
        .set('Authorization', 'Bearer fictional-token')
        .send(input)
        .expect(403);
      expect(transaction).not.toHaveBeenCalled();
    },
  );

  it.each([
    StaffRole.STORE_STAFF,
    StaffRole.WAREHOUSE_STAFF,
    StaffRole.SUPPORT_STAFF,
  ])(
    'denies server-resolved role %s despite a forged admin query',
    async (role) => {
      findStaff.mockResolvedValue({ ...profile, role });
      await patch()
        .query({ role: 'ADMIN' })
        .set('Authorization', 'Bearer fictional-token')
        .send(input)
        .expect(403);
      expect(transaction).not.toHaveBeenCalled();
    },
  );

  it('rejects a malformed claim UUID before opening a transaction', async () => {
    await patch('invalid')
      .set('Authorization', 'Bearer fictional-token')
      .send(input)
      .expect(400);
    expect(transaction).not.toHaveBeenCalled();
  });

  it.each([
    {},
    { assessorId },
    { expectedVersion: 1 },
    { ...input, assessorId: 'invalid' },
    { ...input, expectedVersion: '1' },
    { ...input, expectedVersion: 0 },
    { ...input, expectedVersion: 1.5 },
    { ...input, expectedVersion: 2_147_483_648 },
    { ...input, actorId: staffId },
    { ...input, role: 'ADMIN' },
    { ...input, status: ClaimStatus.ASSESSMENT },
  ])('rejects invalid or server-owned body fields: %j', async (body) => {
    await patch()
      .set('Authorization', 'Bearer fictional-token')
      .send(body)
      .expect(400);
    expect(transaction).not.toHaveBeenCalled();
  });

  it('returns 404 for a missing claim', async () => {
    findClaim.mockResolvedValue(null);
    const response = await patch()
      .set('Authorization', 'Bearer fictional-token')
      .send(input)
      .expect(404);
    expect(response.body.message).toBe('Claim not found');
    expect(updateMany).not.toHaveBeenCalled();
  });

  it('returns 404 for an ineligible assessor', async () => {
    findAssessor.mockResolvedValue(null);
    const response = await patch()
      .set('Authorization', 'Bearer fictional-token')
      .send(input)
      .expect(404);
    expect(response.body.message).toBe('Active warehouse assessor not found');
    expect(updateMany).not.toHaveBeenCalled();
  });

  it.each(['stale', 'status', 'race', 'limit'])(
    'returns 409 for %s conflicts without creating history',
    async (scenario) => {
      let body = input;
      if (scenario === 'stale')
        findClaim.mockResolvedValue({ ...claim, version: 2 });
      if (scenario === 'status')
        findClaim.mockResolvedValue({
          ...claim,
          status: ClaimStatus.ASSESSMENT,
        });
      if (scenario === 'race') updateMany.mockResolvedValue({ count: 0 });
      if (scenario === 'limit') {
        findClaim.mockResolvedValue({ ...claim, version: 2_147_483_647 });
        body = { ...input, expectedVersion: 2_147_483_647 };
      }
      await patch()
        .set('Authorization', 'Bearer fictional-token')
        .send(body)
        .expect(409);
      expect(createHistory).not.toHaveBeenCalled();
    },
  );

  it.each(['profile', 'claim', 'assessor', 'update', 'history'])(
    'hides private %s database failures',
    async (stage) => {
      const failure = new Error('Fictional private database details');
      if (stage === 'profile') findStaff.mockRejectedValue(failure);
      if (stage === 'claim') findClaim.mockRejectedValue(failure);
      if (stage === 'assessor') findAssessor.mockRejectedValue(failure);
      if (stage === 'update') updateMany.mockRejectedValue(failure);
      if (stage === 'history') createHistory.mockRejectedValue(failure);
      const response = await patch()
        .set('Authorization', 'Bearer fictional-token')
        .send(input)
        .expect(500);
      expect(response.body).toEqual({
        statusCode: 500,
        message: 'Internal server error',
      });
    },
  );

  it('defensively rejects a direct controller call without resolved staff', async () => {
    await expect(
      app!.get(ClaimsController).assignAssessor(id, input, {} as StaffRequest),
    ).rejects.toMatchObject({ status: 401 });
    expect(transaction).not.toHaveBeenCalled();
  });
});

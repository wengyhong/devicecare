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
import { StaffRole } from '../src/generated/prisma/enums.js';

describe('GET /api/claims/assignable-assessors', () => {
  const staffId = '11111111-1111-4111-8111-111111111111';
  const profile = {
    id: staffId,
    role: StaffRole.ADMIN as StaffRole,
    isActive: true,
    assignments: [],
  };
  const assessor = {
    id: '22222222-2222-4222-8222-222222222222',
    displayName: 'Fictional Warehouse Staff',
  };
  const now = Math.floor(Date.now() / 1000);
  const claims: SupabaseTokenClaims = {
    sub: '33333333-3333-4333-8333-333333333333',
    session_id: '44444444-4444-4444-8444-444444444444',
    role: 'authenticated',
    is_anonymous: false,
    iat: now,
    exp: now + 300,
  };
  const verify = jest.fn<(token: string) => Promise<SupabaseTokenClaims>>();
  const findStaff =
    jest.fn<(query: unknown) => Promise<typeof profile | null>>();
  const findMany =
    jest.fn<
      (query: unknown) => Promise<(typeof assessor & { authUserId?: string })[]>
    >();
  let app: INestApplication | undefined;
  beforeEach(async () => {
    app = undefined;
    verify.mockReset().mockResolvedValue(claims);
    findStaff.mockReset().mockResolvedValue(profile);
    findMany.mockReset().mockResolvedValue([assessor]);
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
      .useValue({ staffProfile: { findUnique: findStaff, findMany } })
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
  function get() {
    return request(app!.getHttpServer()).get(
      '/api/claims/assignable-assessors',
    );
  }

  it('routes the static path without UUID parsing and returns only IDs and names for an admin with no stores', async () => {
    findMany.mockResolvedValue([
      { ...assessor, authUserId: 'fictional-private-auth-id' },
    ]);
    const response = await get()
      .set('Authorization', 'Bearer fictional-token')
      .expect(200);
    expect(response.body).toEqual([assessor]);
    expect(verify).toHaveBeenCalledWith('fictional-token');
    expect(findStaff).toHaveBeenCalledWith(
      expect.objectContaining({ where: { authUserId: claims.sub } }),
    );
    expect(findMany).toHaveBeenCalledWith({
      where: { role: StaffRole.WAREHOUSE_STAFF, isActive: true },
      select: { id: true, displayName: true },
      orderBy: [{ displayName: 'asc' }, { id: 'asc' }],
    });
  });
  it('returns an empty array when no assessors are eligible', async () => {
    findMany.mockResolvedValue([]);
    const response = await get()
      .set('Authorization', 'Bearer fictional-token')
      .expect(200);
    expect(response.body).toEqual([]);
  });
  it('rejects a missing bearer token before any database query', async () => {
    await get().expect(401);
    expect(verify).not.toHaveBeenCalled();
    expect(findStaff).not.toHaveBeenCalled();
    expect(findMany).not.toHaveBeenCalled();
  });
  it('rejects expired tokens', async () => {
    verify.mockRejectedValue(new errors.JWTExpired('Fictional expiry', {}));
    await get().set('Authorization', 'Bearer fictional-token').expect(401);
    expect(findMany).not.toHaveBeenCalled();
  });
  it('reports unavailable signing keys as 503', async () => {
    verify.mockRejectedValue(new errors.JWKSTimeout());
    await get().set('Authorization', 'Bearer fictional-token').expect(503);
    expect(findMany).not.toHaveBeenCalled();
  });
  it.each([null, { ...profile, isActive: false }])(
    'denies a missing or inactive staff profile: %j',
    async (value) => {
      findStaff.mockResolvedValue(value);
      await get().set('Authorization', 'Bearer fictional-token').expect(403);
      expect(findMany).not.toHaveBeenCalled();
    },
  );
  it.each([
    StaffRole.STORE_STAFF,
    StaffRole.WAREHOUSE_STAFF,
    StaffRole.SUPPORT_STAFF,
  ])(
    'denies server-resolved %s despite forged query parameters',
    async (role) => {
      findStaff.mockResolvedValue({ ...profile, role });
      await get()
        .query({ role: 'ADMIN', staffId })
        .set('Authorization', 'Bearer fictional-token')
        .expect(403);
      expect(findMany).not.toHaveBeenCalled();
    },
  );
  it.each(['profile', 'list'])(
    'hides private %s database failures',
    async (stage) => {
      const failure = new Error('Fictional private database details');
      if (stage === 'profile') findStaff.mockRejectedValue(failure);
      else findMany.mockRejectedValue(failure);
      const response = await get()
        .set('Authorization', 'Bearer fictional-token')
        .expect(500);
      expect(response.body).toEqual({
        statusCode: 500,
        message: 'Internal server error',
      });
    },
  );
  it('rejects a direct controller call without resolved staff', async () => {
    await expect(
      app!.get(ClaimsController).listAssignableAssessors({} as StaffRequest),
    ).rejects.toMatchObject({ status: 401 });
    expect(findMany).not.toHaveBeenCalled();
  });
});

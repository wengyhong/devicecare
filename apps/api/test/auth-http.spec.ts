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
import { ZodError } from 'zod';
import { AppModule } from '../src/app.module.js';
import type { SupabaseTokenClaims } from '../src/auth/supabase-token.schema.js';
import { SupabaseTokenService } from '../src/auth/supabase-token.service.js';
import { PrismaService } from '../src/database/prisma.service.js';
import { StaffRole } from '../src/generated/prisma/enums.js';

type Profile = {
  id: string;
  role: StaffRole;
  isActive: boolean;
  assignments: { storeId: string }[];
};

describe('Authentication HTTP endpoint', () => {
  const authUserId = '11111111-1111-4111-8111-111111111111';
  const staffId = '22222222-2222-4222-8222-222222222222';
  const storeId = '33333333-3333-4333-8333-333333333333';
  const now = Math.floor(Date.now() / 1000);
  const claims: SupabaseTokenClaims = {
    sub: authUserId,
    session_id: '44444444-4444-4444-8444-444444444444',
    role: 'authenticated',
    is_anonymous: false,
    iat: now,
    exp: now + 300,
  };
  const profile: Profile = {
    id: staffId,
    role: StaffRole.STORE_STAFF,
    isActive: true,
    assignments: [{ storeId }],
  };
  const verify = jest.fn<(token: string) => Promise<SupabaseTokenClaims>>();
  const findUnique = jest.fn<(query: unknown) => Promise<Profile | null>>();
  let app: INestApplication | undefined;

  beforeEach(async () => {
    app = undefined;
    verify.mockReset().mockResolvedValue(claims);
    findUnique.mockReset().mockResolvedValue(profile);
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
      .useValue({ staffProfile: { findUnique } })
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

  function getMe() {
    return request(app!.getHttpServer()).get('/api/auth/me');
  }

  it('rejects a missing bearer token before verification or database access', async () => {
    const response = await getMe().expect(401);

    expect(response.body).toEqual({
      statusCode: 401,
      error: 'Unauthorized',
      message: 'A bearer token is required',
    });
    expect(verify).not.toHaveBeenCalled();
    expect(findUnique).not.toHaveBeenCalled();
  });

  it.each(['Basic fictional-token', 'Bearer', 'Bearer one two'])(
    'rejects malformed authorization header %j',
    async (header) => {
      await getMe().set('Authorization', header).expect(401);
      expect(verify).not.toHaveBeenCalled();
      expect(findUnique).not.toHaveBeenCalled();
    },
  );

  it.each(Object.values(StaffRole))(
    'returns only resolved staff access for active role %s',
    async (role) => {
      findUnique.mockResolvedValue({ ...profile, role });
      const response = await getMe()
        .set('Authorization', 'bearer fictional-token')
        .expect(200);

      expect(response.body).toEqual({ staffId, role, storeIds: [storeId] });
      expect(verify).toHaveBeenCalledWith('fictional-token');
      expect(findUnique).toHaveBeenCalledWith(
        expect.objectContaining({ where: { authUserId } }),
      );
    },
  );

  it('allows an active profile with no store assignments to view its own access', async () => {
    findUnique.mockResolvedValue({ ...profile, assignments: [] });
    const response = await getMe()
      .set('Authorization', 'Bearer fictional-token')
      .expect(200);

    expect(response.body).toEqual({
      staffId,
      role: StaffRole.STORE_STAFF,
      storeIds: [],
    });
  });

  it.each([
    { name: 'missing profile', value: null },
    { name: 'inactive profile', value: { ...profile, isActive: false } },
  ])('denies a $name', async ({ value }) => {
    findUnique.mockResolvedValue(value);
    const response = await getMe()
      .set('Authorization', 'Bearer fictional-token')
      .expect(403);

    expect(response.body).toEqual({
      statusCode: 403,
      error: 'Forbidden',
      message: 'Staff access is not enabled',
    });
  });

  it.each([
    {
      name: 'expired token',
      failure: new errors.JWTExpired('Private token details', {}),
    },
    {
      name: 'invalid signature',
      failure: new errors.JWSSignatureVerificationFailed(
        'Private token details',
      ),
    },
    { name: 'invalid application claims', failure: new ZodError([]) },
  ])('returns a generic 401 for $name', async ({ failure }) => {
    verify.mockRejectedValue(failure);
    const response = await getMe()
      .set('Authorization', 'Bearer fictional-token')
      .expect(401);

    expect(response.body).toEqual({
      statusCode: 401,
      error: 'Unauthorized',
      message: 'Invalid or expired access token',
    });
    expect(findUnique).not.toHaveBeenCalled();
  });

  it.each([
    { name: 'key timeout', failure: new errors.JWKSTimeout() },
    {
      name: 'network failure',
      failure: new Error('Private connection details'),
    },
  ])('returns a generic 503 for $name', async ({ failure }) => {
    verify.mockRejectedValue(failure);
    const response = await getMe()
      .set('Authorization', 'Bearer fictional-token')
      .expect(503);

    expect(response.body).toEqual({
      statusCode: 503,
      error: 'Service Unavailable',
      message: 'Authentication is temporarily unavailable',
    });
    expect(findUnique).not.toHaveBeenCalled();
  });

  it('returns a generic 500 for database failure without leaking its details', async () => {
    findUnique.mockRejectedValue(new Error('Private database details'));
    const response = await getMe()
      .set('Authorization', 'Bearer fictional-token')
      .expect(500);

    expect(response.body).toEqual({
      statusCode: 500,
      message: 'Internal server error',
    });
  });

  it('ignores identity and permissions supplied through query parameters or headers', async () => {
    const response = await getMe()
      .query({
        authUserId: 'fictional-impostor',
        role: 'ADMIN',
        storeIds: ['other-store'],
      })
      .set('Authorization', 'Bearer fictional-token')
      .set('X-Staff-Role', 'ADMIN')
      .expect(200);

    expect(response.body).toEqual({
      staffId,
      role: StaffRole.STORE_STAFF,
      storeIds: [storeId],
    });
    expect(findUnique).toHaveBeenCalledWith(
      expect.objectContaining({ where: { authUserId } }),
    );
  });

  it('refreshes permissions and rejects deactivation on subsequent requests', async () => {
    const first = await getMe()
      .set('Authorization', 'Bearer fictional-token')
      .expect(200);
    expect(first.body.storeIds).toEqual([storeId]);

    findUnique.mockResolvedValue({
      ...profile,
      role: StaffRole.SUPPORT_STAFF,
      assignments: [],
    });
    const second = await getMe()
      .set('Authorization', 'Bearer fictional-token')
      .expect(200);
    expect(second.body).toEqual({
      staffId,
      role: StaffRole.SUPPORT_STAFF,
      storeIds: [],
    });

    findUnique.mockResolvedValue({ ...profile, isActive: false });
    await getMe().set('Authorization', 'Bearer fictional-token').expect(403);
    expect(findUnique).toHaveBeenCalledTimes(3);
  });

  it('keeps health public when authentication services are registered', async () => {
    await request(app!.getHttpServer()).get('/api/health').expect(200);
    expect(verify).not.toHaveBeenCalled();
    expect(findUnique).not.toHaveBeenCalled();
  });

  it('does not expose the identity route without the API prefix', async () => {
    await request(app!.getHttpServer()).get('/auth/me').expect(404);
    expect(verify).not.toHaveBeenCalled();
    expect(findUnique).not.toHaveBeenCalled();
  });
});

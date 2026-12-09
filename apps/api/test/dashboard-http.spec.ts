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
import type { SupabaseTokenClaims } from '../src/auth/supabase-token.schema.js';
import { PrismaService } from '../src/database/prisma.service.js';
import { DashboardService } from '../src/dashboard/dashboard.service.js';
import type { DashboardSummary } from '../src/dashboard/dashboard-summary.js';
import { StaffRole } from '../src/generated/prisma/enums.js';

describe('Dashboard HTTP endpoint', () => {
  const authUserId = '11111111-1111-4111-8111-111111111111';
  const staffId = '22222222-2222-4222-8222-222222222222';
  const storeId = '33333333-3333-4333-8333-333333333333';
  const profile = {
    id: staffId,
    role: StaffRole.STORE_STAFF as StaffRole,
    isActive: true,
    assignments: [{ storeId }],
  };
  const verify = jest.fn<(token: string) => Promise<SupabaseTokenClaims>>();
  const findUnique =
    jest.fn<(query: unknown) => Promise<typeof profile | null>>();
  const getSummary = jest.fn<DashboardService['getSummary']>();
  const summary: DashboardSummary = {
    generatedAt: '2026-12-09T12:00:00.000Z',
    assessmentSlaHours: 48,
    openClaims: 0,
    claimsByStatus: {
      SUBMITTED: 0,
      ASSESSMENT: 0,
      DECISION_PENDING: 0,
      ACTION_IN_PROGRESS: 0,
      RESOLVED: 0,
    },
    claimsByStore: [],
    overdueAssessments: 0,
    averageResolutionHours: null,
    workQueue: { total: 0, items: [] },
  };
  let app: INestApplication | undefined;

  beforeEach(async () => {
    app = undefined;
    const now = Math.floor(Date.now() / 1000);
    verify.mockReset().mockResolvedValue({
      sub: authUserId,
      session_id: '44444444-4444-4444-8444-444444444444',
      role: 'authenticated',
      is_anonymous: false,
      iat: now,
      exp: now + 300,
    });
    findUnique.mockReset().mockResolvedValue(profile);
    getSummary.mockReset().mockResolvedValue(summary);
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
      .overrideProvider(DashboardService)
      .useValue({ getSummary })
      .compile();
    app = module.createNestApplication({ logger: false });
    app.setGlobalPrefix('api');
    await app.init();
  });

  afterEach(async () => {
    await app?.close();
  });

  function dashboard() {
    return request(app!.getHttpServer()).get('/api/dashboard');
  }

  it('returns 401 before token verification or service access when no token is supplied', async () => {
    await dashboard().expect(401);
    expect(verify).not.toHaveBeenCalled();
    expect(findUnique).not.toHaveBeenCalled();
    expect(getSummary).not.toHaveBeenCalled();
  });

  it.each(['Basic fictional-token', 'Bearer', 'Bearer one two'])(
    'rejects malformed authorization %j',
    async (header) => {
      await dashboard().set('Authorization', header).expect(401);
      expect(verify).not.toHaveBeenCalled();
      expect(getSummary).not.toHaveBeenCalled();
    },
  );

  it.each(Object.values(StaffRole))(
    'returns the summary using verified %s access',
    async (role) => {
      findUnique.mockResolvedValue({ ...profile, role });
      const response = await dashboard()
        .query({
          role: 'ADMIN',
          staffId: 'another-staff',
          storeId: 'another-store',
        })
        .set('Authorization', 'Bearer fictional-token')
        .expect(200);
      expect(response.body).toEqual(summary);
      expect(verify).toHaveBeenCalledWith('fictional-token');
      expect(findUnique).toHaveBeenCalledWith(
        expect.objectContaining({ where: { authUserId } }),
      );
      expect(getSummary).toHaveBeenCalledTimes(1);
      expect(getSummary).toHaveBeenCalledWith({
        staffId,
        role,
        storeIds: [storeId],
      });
    },
  );

  it.each([null, { ...profile, isActive: false }])(
    'returns 403 for absent or inactive staff',
    async (value) => {
      findUnique.mockResolvedValue(value);
      await dashboard()
        .set('Authorization', 'Bearer fictional-token')
        .expect(403);
      expect(getSummary).not.toHaveBeenCalled();
    },
  );

  it('returns 401 for an expired token without looking up staff', async () => {
    verify.mockRejectedValue(
      new errors.JWTExpired('Private token details', {}),
    );
    const response = await dashboard()
      .set('Authorization', 'Bearer fictional-token')
      .expect(401);
    expect(response.body.message).toBe('Invalid or expired access token');
    expect(findUnique).not.toHaveBeenCalled();
    expect(getSummary).not.toHaveBeenCalled();
  });

  it('returns 503 when authentication is unavailable', async () => {
    verify.mockRejectedValue(new errors.JWKSTimeout());
    await dashboard()
      .set('Authorization', 'Bearer fictional-token')
      .expect(503);
    expect(getSummary).not.toHaveBeenCalled();
  });

  it('returns a generic 500 when the dashboard service fails', async () => {
    getSummary.mockRejectedValue(new Error('Private database details'));
    const response = await dashboard()
      .set('Authorization', 'Bearer fictional-token')
      .expect(500);
    expect(response.body).toEqual({
      statusCode: 500,
      message: 'Internal server error',
    });
  });
});

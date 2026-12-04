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
import type { ClaimsService } from '../src/claims/claims.service.js';
import type { StaffRequest } from '../src/auth/staff-request.js';
import { PrismaService } from '../src/database/prisma.service.js';
import { SupabaseTokenService } from '../src/auth/supabase-token.service.js';
import type { SupabaseTokenClaims } from '../src/auth/supabase-token.schema.js';
import {
  ClaimHistoryAction,
  ClaimStatus,
  DecisionOutcome,
  StaffRole,
} from '../src/generated/prisma/enums.js';

describe('PATCH /api/claims/:id/action/complete', () => {
  const id = '11111111-1111-4111-8111-111111111111';
  const staffId = '22222222-2222-4222-8222-222222222222';
  const input = {
    expectedVersion: 6,
    completionDetails: 'Fictional repair completed.\nDevice tested.',
  };
  const profile = {
    id: staffId,
    role: StaffRole.ADMIN as StaffRole,
    isActive: true,
    assignments: [],
  };
  type ActionClaim = Awaited<
    ReturnType<ClaimsService['findClaimForActionCompletion']>
  >;
  const claim: ActionClaim = {
    id,
    status: ClaimStatus.ACTION_IN_PROGRESS,
    version: 6,
    assignedAssessorId: staffId,
    resolvedAt: null,
    decision: {
      id: '55555555-5555-4555-8555-555555555555',
      outcome: DecisionOutcome.REPAIR,
    },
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
  const findClaim = jest.fn<(query: unknown) => Promise<ActionClaim | null>>();
  const updateMany = jest.fn<(query: unknown) => Promise<{ count: number }>>();
  const createHistory = jest.fn<(query: unknown) => Promise<unknown>>();
  const tx = {
    claim: { findFirst: findClaim, updateMany },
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
    findClaim.mockReset().mockResolvedValue(claim);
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
      `/api/claims/${claimId}/action/complete`,
    );
  }

  for (const role of [StaffRole.ADMIN, StaffRole.WAREHOUSE_STAFF]) {
    it.each([DecisionOutcome.REPAIR, DecisionOutcome.REPLACEMENT])(
      `completes %s as ${role} with 200 and server-resolved actor`,
      async (outcome) => {
        findStaff.mockResolvedValue({ ...profile, role });
        findClaim.mockResolvedValue({
          ...claim,
          decision: { ...claim.decision!, outcome },
        });
        const before = Date.now();
        const response = await patch()
          .set('Authorization', 'Bearer fictional-token')
          .send({
            ...input,
            completionDetails: ` \n${input.completionDetails}\t `,
          })
          .expect(200);
        const after = Date.now();
        expect(response.body).toEqual({
          id,
          status: ClaimStatus.RESOLVED,
          version: 7,
          resolvedAt: expect.any(String),
        });
        expect(response.body.resolvedAt).toMatch(/Z$/);
        expect(Date.parse(response.body.resolvedAt)).toBeGreaterThanOrEqual(
          before,
        );
        expect(Date.parse(response.body.resolvedAt)).toBeLessThanOrEqual(after);
        expect(verify).toHaveBeenCalledWith('fictional-token');
        expect(findStaff).toHaveBeenCalledWith(
          expect.objectContaining({ where: { authUserId: claims.sub } }),
        );
        expect(findClaim).toHaveBeenCalledWith(
          expect.objectContaining({
            where: {
              id,
              ...(role === StaffRole.WAREHOUSE_STAFF
                ? { assignedAssessorId: staffId }
                : {}),
            },
          }),
        );
        expect(createHistory).toHaveBeenCalledWith({
          data: {
            claimId: id,
            actorId: staffId,
            claimVersion: 7,
            action: ClaimHistoryAction.ACTION_COMPLETED,
            fromStatus: ClaimStatus.ACTION_IN_PROGRESS,
            toStatus: ClaimStatus.RESOLVED,
            changes: {
              decisionId: claim.decision!.id,
              outcome,
              completionDetails: input.completionDetails,
              resolvedAt: response.body.resolvedAt,
            },
          },
        });
      },
    );
  }
  it('authenticates before UUID and body validation', async () => {
    await patch('invalid').send({}).expect(401);
    expect(verify).not.toHaveBeenCalled();
    expect(transaction).not.toHaveBeenCalled();
  });
  it('rejects expired tokens before staff lookup', async () => {
    verify.mockRejectedValue(new errors.JWTExpired('Fictional expiry', {}));
    await patch()
      .set('Authorization', 'Bearer fictional-token')
      .send(input)
      .expect(401);
    expect(findStaff).not.toHaveBeenCalled();
    expect(transaction).not.toHaveBeenCalled();
  });
  it('returns 503 when signing keys are unavailable', async () => {
    verify.mockRejectedValue(new errors.JWKSTimeout());
    await patch()
      .set('Authorization', 'Bearer fictional-token')
      .send(input)
      .expect(503);
    expect(transaction).not.toHaveBeenCalled();
  });
  it.each([null, { ...profile, isActive: false }])(
    'denies missing or inactive staff %j',
    async (value) => {
      findStaff.mockResolvedValue(value);
      await patch()
        .set('Authorization', 'Bearer fictional-token')
        .send(input)
        .expect(403);
      expect(transaction).not.toHaveBeenCalled();
    },
  );
  it.each([StaffRole.STORE_STAFF, StaffRole.SUPPORT_STAFF])(
    'denies %s despite forged admin query values',
    async (role) => {
      findStaff.mockResolvedValue({ ...profile, role });
      await patch()
        .query({ role: 'ADMIN', staffId })
        .set('Authorization', 'Bearer fictional-token')
        .send(input)
        .expect(403);
      expect(transaction).not.toHaveBeenCalled();
    },
  );
  it('rejects malformed claim UUIDs before opening a transaction', async () => {
    await patch('invalid')
      .set('Authorization', 'Bearer fictional-token')
      .send(input)
      .expect(400);
    expect(transaction).not.toHaveBeenCalled();
  });
  it.each([
    { name: 'missing fields', body: {} },
    { name: 'missing details', body: { expectedVersion: 6 } },
    {
      name: 'missing version',
      body: { completionDetails: 'Fictional completion' },
    },
    ...['', ' \n\t ', 'x'.repeat(4001), null, 123, [], {}].map(
      (completionDetails, index) => ({
        name: `invalid details ${index}`,
        body: { ...input, completionDetails },
      }),
    ),
    ...['6', 0, -1, 1.5, 2_147_483_648, null].map((expectedVersion, index) => ({
      name: `invalid version ${index}`,
      body: { ...input, expectedVersion },
    })),
    ...[
      'actorId',
      'staffId',
      'role',
      'status',
      'resolvedAt',
      'claimId',
      'outcome',
    ].map((field) => ({
      name: `server-owned ${field}`,
      body: { ...input, [field]: 'unexpected' },
    })),
  ])('rejects $name before opening a transaction', async ({ body }) => {
    await patch()
      .set('Authorization', 'Bearer fictional-token')
      .send(body)
      .expect(400);
    expect(transaction).not.toHaveBeenCalled();
  });
  it.each([1, 4000])('accepts trimmed completion length %s', async (length) => {
    const completionDetails = 'x'.repeat(length);
    await patch()
      .set('Authorization', 'Bearer fictional-token')
      .send({ ...input, completionDetails: `  ${completionDetails}\n` })
      .expect(200);
    expect(createHistory).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          changes: expect.objectContaining({ completionDetails }),
        }),
      }),
    );
  });
  it.each([StaffRole.ADMIN, StaffRole.WAREHOUSE_STAFF])(
    'returns generic 404 for a missing or out-of-scope claim as %s',
    async (role) => {
      findStaff.mockResolvedValue({ ...profile, role });
      findClaim.mockResolvedValue(null);
      const response = await patch()
        .set('Authorization', 'Bearer fictional-token')
        .send(input)
        .expect(404);
      expect(response.body.message).toBe('Claim not found');
      expect(updateMany).not.toHaveBeenCalled();
      expect(createHistory).not.toHaveBeenCalled();
    },
  );
  it.each([
    ClaimStatus.SUBMITTED,
    ClaimStatus.ASSESSMENT,
    ClaimStatus.DECISION_PENDING,
    ClaimStatus.RESOLVED,
  ])('returns 409 for status %s', async (status) => {
    findClaim.mockResolvedValue({ ...claim, status });
    await patch()
      .set('Authorization', 'Bearer fictional-token')
      .send(input)
      .expect(409);
    expect(updateMany).not.toHaveBeenCalled();
    expect(createHistory).not.toHaveBeenCalled();
  });
  it.each([
    'missing decision',
    'rejection decision',
    'resolved timestamp',
    'stale version',
    'conditional update',
    'version limit',
  ])('returns 409 for %s without appending history', async (scenario) => {
    let body = input;
    if (scenario === 'missing decision')
      findClaim.mockResolvedValue({ ...claim, decision: null });
    if (scenario === 'rejection decision')
      findClaim.mockResolvedValue({
        ...claim,
        decision: { ...claim.decision!, outcome: DecisionOutcome.REJECTION },
      });
    if (scenario === 'resolved timestamp')
      findClaim.mockResolvedValue({ ...claim, resolvedAt: new Date() });
    if (scenario === 'stale version')
      findClaim.mockResolvedValue({ ...claim, version: 7 });
    if (scenario === 'conditional update')
      updateMany.mockResolvedValue({ count: 0 });
    if (scenario === 'version limit') {
      findClaim.mockResolvedValue({ ...claim, version: 2_147_483_647 });
      body = { ...input, expectedVersion: 2_147_483_647 };
    }
    await patch()
      .set('Authorization', 'Bearer fictional-token')
      .send(body)
      .expect(409);
    expect(createHistory).not.toHaveBeenCalled();
  });
  it.each(['profile', 'transaction', 'read', 'update', 'history'])(
    'hides private %s database failures',
    async (stage) => {
      const failure = new Error('Fictional private database details');
      if (stage === 'profile') findStaff.mockRejectedValue(failure);
      if (stage === 'transaction') transaction.mockRejectedValue(failure);
      if (stage === 'read') findClaim.mockRejectedValue(failure);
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
  it('defensively rejects direct controller calls without verified staff', async () => {
    await expect(
      app!.get(ClaimsController).completeAction(id, input, {} as StaffRequest),
    ).rejects.toMatchObject({ status: 401 });
    expect(transaction).not.toHaveBeenCalled();
  });
});

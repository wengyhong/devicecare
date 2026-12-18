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
import {
  ClaimHistoryAction,
  ClaimStatus,
  DecisionOutcome,
  StaffRole,
} from '../src/generated/prisma/enums.js';

describe('POST /api/claims/:id/decision', () => {
  const id = '11111111-1111-4111-8111-111111111111';
  const staffId = '22222222-2222-4222-8222-222222222222';
  const decisionId = '55555555-5555-4555-8555-555555555555';
  const input = { expectedVersion: 5, outcome: DecisionOutcome.REPAIR };
  const profile = {
    id: staffId,
    role: StaffRole.ADMIN as StaffRole,
    isActive: true,
    assignments: [],
  };
  type DecisionClaim = {
    id: string;
    status: ClaimStatus;
    version: number;
    assessment: { id: string } | null;
    decision: { id: string } | null;
    purchaseRecordId: string;
  };
  const claim: DecisionClaim = {
    id,
    status: ClaimStatus.DECISION_PENDING,
    version: 5,
    assessment: { id: '66666666-6666-4666-8666-666666666666' },
    decision: null,
    purchaseRecordId: '88888888-8888-4888-8888-888888888888',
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
  type DecisionData = {
    claimId: string;
    decidedById: string;
    outcome: DecisionOutcome;
    rejectionReason: string | null;
  };
  const createdAt = new Date('2026-12-04T12:00:00.123+08:00');
  const verify = jest.fn<(token: string) => Promise<SupabaseTokenClaims>>();
  const findStaff =
    jest.fn<(query: unknown) => Promise<typeof profile | null>>();
  const purchase = { storeId: '77777777-7777-4777-8777-777777777777' };
  const findPurchase = jest.fn<(query: unknown) => Promise<typeof purchase>>();
  const findClaim =
    jest.fn<(query: unknown) => Promise<DecisionClaim | null>>();
  const updateMany = jest.fn<(query: unknown) => Promise<{ count: number }>>();
  const createDecision =
    jest.fn<
      (query: {
        data: DecisionData;
      }) => Promise<DecisionData & { id: string; createdAt: Date }>
    >();
  const createOutbox = jest.fn<(query: unknown) => Promise<unknown>>();
  const createHistory = jest.fn<(query: unknown) => Promise<unknown>>();
  const tx = {
    claim: { findUnique: findClaim, updateMany },
    decision: { create: createDecision },
    purchaseRecord: { findUniqueOrThrow: findPurchase },
    claimHistory: { create: createHistory },
    outboxEvent: { create: createOutbox },
  };
  const transaction =
    jest.fn<
      (callback: (client: typeof tx) => Promise<unknown>) => Promise<unknown>
    >();
  let app: INestApplication | undefined;

  beforeEach(async () => {
    app = undefined;
    findPurchase.mockReset().mockResolvedValue(purchase);
    verify.mockReset().mockResolvedValue(claims);
    findStaff.mockReset().mockResolvedValue(profile);
    findClaim.mockReset().mockResolvedValue({ ...claim });
    updateMany.mockReset().mockResolvedValue({ count: 1 });
    createDecision.mockReset().mockImplementation(async ({ data }) => ({
      ...data,
      id: decisionId,
      createdAt,
      internalMetadata: 'Fictional private field',
    }));
    createOutbox.mockReset().mockResolvedValue({});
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
  function post(claimId = id) {
    return request(app!.getHttpServer()).post(
      `/api/claims/${claimId}/decision`,
    );
  }

  it.each([
    DecisionOutcome.REPAIR,
    DecisionOutcome.REPLACEMENT,
    DecisionOutcome.REJECTION,
  ])(
    'records %s with 201, public fields and server-resolved deciding actor',
    async (outcome) => {
      const reason = 'Fictional policy excludes accidental damage.';
      const body =
        outcome === DecisionOutcome.REJECTION
          ? { ...input, outcome, rejectionReason: ` \n${reason}\t ` }
          : { ...input, outcome };
      const before = Date.now();
      const response = await post()
        .set('Authorization', 'Bearer fictional-token')
        .send(body)
        .expect(201);
      const after = Date.now();
      const rejected = outcome === DecisionOutcome.REJECTION;
      expect(response.body).toEqual({
        id,
        status: rejected
          ? ClaimStatus.RESOLVED
          : ClaimStatus.ACTION_IN_PROGRESS,
        version: 6,
        resolvedAt: rejected ? expect.any(String) : null,
        decision: {
          id: decisionId,
          outcome,
          rejectionReason: rejected ? reason : null,
          decidedById: staffId,
          createdAt: '2026-12-04T04:00:00.123Z',
        },
      });
      if (rejected) {
        expect(response.body.resolvedAt).toMatch(/Z$/);
        expect(Date.parse(response.body.resolvedAt)).toBeGreaterThanOrEqual(
          before,
        );
        expect(Date.parse(response.body.resolvedAt)).toBeLessThanOrEqual(after);
      }
      expect(verify).toHaveBeenCalledWith('fictional-token');
      expect(findStaff).toHaveBeenCalledWith(
        expect.objectContaining({ where: { authUserId: claims.sub } }),
      );
      expect(createDecision).toHaveBeenCalledWith({
        data: {
          claimId: id,
          decidedById: staffId,
          outcome,
          rejectionReason: rejected ? reason : null,
        },
      });
      expect(createHistory).toHaveBeenCalledWith({
        data: {
          claimId: id,
          actorId: staffId,
          claimVersion: 6,
          action: ClaimHistoryAction.DECISION_RECORDED,
          fromStatus: ClaimStatus.DECISION_PENDING,
          toStatus: response.body.status,
          changes: {
            decisionId,
            outcome,
            rejectionReason: rejected ? reason : null,
            resolvedAt: response.body.resolvedAt,
          },
        },
      });
    },
  );

  it('authenticates before UUID and body validation', async () => {
    await post('invalid').send({}).expect(401);
    expect(verify).not.toHaveBeenCalled();
    expect(transaction).not.toHaveBeenCalled();
  });
  it('rejects expired tokens before staff lookup', async () => {
    verify.mockRejectedValue(new errors.JWTExpired('Fictional expiry', {}));
    await post()
      .set('Authorization', 'Bearer fictional-token')
      .send(input)
      .expect(401);
    expect(findStaff).not.toHaveBeenCalled();
    expect(transaction).not.toHaveBeenCalled();
  });
  it('reports unavailable signing keys as 503', async () => {
    verify.mockRejectedValue(new errors.JWKSTimeout());
    await post()
      .set('Authorization', 'Bearer fictional-token')
      .send(input)
      .expect(503);
    expect(transaction).not.toHaveBeenCalled();
  });
  it.each([null, { ...profile, isActive: false }])(
    'denies a missing or inactive staff profile: %j',
    async (value) => {
      findStaff.mockResolvedValue(value);
      await post()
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
  ])('denies role %s despite a forged admin query', async (role) => {
    findStaff.mockResolvedValue({ ...profile, role });
    await post()
      .query({ role: 'ADMIN', staffId })
      .set('Authorization', 'Bearer fictional-token')
      .send(input)
      .expect(403);
    expect(transaction).not.toHaveBeenCalled();
  });
  it('rejects a malformed UUID before opening a transaction', async () => {
    await post('invalid')
      .set('Authorization', 'Bearer fictional-token')
      .send(input)
      .expect(400);
    expect(transaction).not.toHaveBeenCalled();
  });

  it.each([
    {},
    { expectedVersion: 5 },
    { outcome: DecisionOutcome.REPAIR },
    { ...input, outcome: 'REFUND' },
    { ...input, outcome: 'repair' },
    { ...input, outcome: null },
    { ...input, expectedVersion: '5' },
    { ...input, expectedVersion: 0 },
    { ...input, expectedVersion: -1 },
    { ...input, expectedVersion: 1.5 },
    { ...input, expectedVersion: 2_147_483_648 },
    { ...input, actorId: staffId },
    { ...input, decidedById: staffId },
    { ...input, role: 'ADMIN' },
    { ...input, status: ClaimStatus.RESOLVED },
    { ...input, resolvedAt: '2026-12-04T04:00:00Z' },
    { ...input, claimId: id },
  ])('rejects invalid or server-owned fields: %j', async (body) => {
    await post()
      .set('Authorization', 'Bearer fictional-token')
      .send(body)
      .expect(400);
    expect(transaction).not.toHaveBeenCalled();
  });
  it.each([DecisionOutcome.REPAIR, DecisionOutcome.REPLACEMENT])(
    'rejects a rejection reason attached to %s',
    async (outcome) => {
      await post()
        .set('Authorization', 'Bearer fictional-token')
        .send({ ...input, outcome, rejectionReason: 'Fictional reason' })
        .expect(400);
      expect(transaction).not.toHaveBeenCalled();
    },
  );
  it.each([
    { name: 'missing', value: undefined },
    { name: 'empty', value: '' },
    { name: 'whitespace-only', value: ' \n\t ' },
    { name: 'overlong', value: 'x'.repeat(2001) },
    { name: 'null', value: null },
    { name: 'number', value: 123 },
    { name: 'array', value: [] },
  ])(
    'rejects a $name rejection reason before querying the claim',
    async ({ value }) => {
      await post()
        .set('Authorization', 'Bearer fictional-token')
        .send({
          ...input,
          outcome: DecisionOutcome.REJECTION,
          rejectionReason: value,
        })
        .expect(400);
      expect(transaction).not.toHaveBeenCalled();
    },
  );
  it.each([1, 2000])(
    'accepts trimmed rejection reason length %s',
    async (length) => {
      const reason = 'x'.repeat(length);
      const response = await post()
        .set('Authorization', 'Bearer fictional-token')
        .send({
          ...input,
          outcome: DecisionOutcome.REJECTION,
          rejectionReason: `  ${reason} \n`,
        })
        .expect(201);
      expect(response.body.decision.rejectionReason).toBe(reason);
    },
  );

  it('returns 404 for a missing claim without writing', async () => {
    findClaim.mockResolvedValue(null);
    await post()
      .set('Authorization', 'Bearer fictional-token')
      .send(input)
      .expect(404);
    expect(updateMany).not.toHaveBeenCalled();
  });
  it.each([
    ClaimStatus.SUBMITTED,
    ClaimStatus.ASSESSMENT,
    ClaimStatus.ACTION_IN_PROGRESS,
    ClaimStatus.RESOLVED,
  ])('returns 409 for status %s', async (status) => {
    findClaim.mockResolvedValue({ ...claim, status });
    await post()
      .set('Authorization', 'Bearer fictional-token')
      .send(input)
      .expect(409);
    expect(updateMany).not.toHaveBeenCalled();
    expect(createDecision).not.toHaveBeenCalled();
  });
  it.each([
    'missing assessment',
    'existing decision',
    'stale version',
    'conditional update',
    'version limit',
  ])(
    'returns 409 for %s without inserting a decision or history',
    async (scenario) => {
      let body = input;
      if (scenario === 'missing assessment')
        findClaim.mockResolvedValue({ ...claim, assessment: null });
      if (scenario === 'existing decision')
        findClaim.mockResolvedValue({ ...claim, decision: { id: decisionId } });
      if (scenario === 'stale version')
        findClaim.mockResolvedValue({ ...claim, version: 6 });
      if (scenario === 'conditional update')
        updateMany.mockResolvedValue({ count: 0 });
      if (scenario === 'version limit') {
        findClaim.mockResolvedValue({ ...claim, version: 2_147_483_647 });
        body = { ...input, expectedVersion: 2_147_483_647 };
      }
      await post()
        .set('Authorization', 'Bearer fictional-token')
        .send(body)
        .expect(409);
      expect(createDecision).not.toHaveBeenCalled();
      expect(createHistory).not.toHaveBeenCalled();
    },
  );
  it.each(['profile', 'transaction', 'read', 'update', 'decision', 'history'])(
    'hides private %s database failures',
    async (stage) => {
      const failure = new Error('Fictional private database details');
      if (stage === 'profile') findStaff.mockRejectedValue(failure);
      if (stage === 'transaction') transaction.mockRejectedValue(failure);
      if (stage === 'read') findClaim.mockRejectedValue(failure);
      if (stage === 'update') updateMany.mockRejectedValue(failure);
      if (stage === 'decision') createDecision.mockRejectedValue(failure);
      if (stage === 'history') createHistory.mockRejectedValue(failure);
      const response = await post()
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
      app!.get(ClaimsController).recordDecision(id, input, {} as StaffRequest),
    ).rejects.toMatchObject({ status: 401 });
    expect(transaction).not.toHaveBeenCalled();
  });
});

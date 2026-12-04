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
  StaffRole,
} from '../src/generated/prisma/enums.js';

describe('PATCH /api/claims/:id/assessment/complete', () => {
  const id = '11111111-1111-4111-8111-111111111111';
  const staffId = '22222222-2222-4222-8222-222222222222';
  const input = {
    expectedVersion: 3,
    findings:
      '  Fictional device does not power on.\nCharging port is damaged. \t',
  };
  const profile = {
    id: staffId,
    role: StaffRole.WAREHOUSE_STAFF as StaffRole,
    isActive: true,
    assignments: [],
  };
  const claim = {
    id,
    status: ClaimStatus.ASSESSMENT as ClaimStatus,
    version: 3,
    assignedAssessorId: staffId,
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
  const findClaim = jest.fn<(query: unknown) => Promise<typeof claim | null>>();
  const updateMany = jest.fn<(query: unknown) => Promise<{ count: number }>>();
  const assessment = {
    id: '55555555-5555-4555-8555-555555555555',
    claimId: id,
    assessorId: staffId,
    findings: input.findings.trim(),
    createdAt: new Date('2026-12-04T12:00:00.123+08:00'),
  };
  const createAssessment =
    jest.fn<(query: unknown) => Promise<typeof assessment>>();
  const createHistory = jest.fn<(query: unknown) => Promise<unknown>>();
  const tx = {
    claim: { findFirst: findClaim, updateMany },
    assessment: { create: createAssessment },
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
    updateMany.mockReset().mockResolvedValue({ count: 1 });
    createAssessment.mockReset().mockImplementation(async (query) => ({
      ...assessment,
      findings: (query as { data: { findings: string } }).data.findings,
    }));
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
      `/api/claims/${claimId}/assessment/complete`,
    );
  }

  it('trims findings and returns the public 200 contract with server-resolved assessor and UTC timestamp', async () => {
    const response = await patch()
      .set('Authorization', 'Bearer fictional-token')
      .send(input)
      .expect(200);
    expect(response.body).toEqual({
      id,
      status: ClaimStatus.DECISION_PENDING,
      version: 4,
      assignedAssessorId: staffId,
      assessment: {
        id: assessment.id,
        assessorId: staffId,
        findings: assessment.findings,
        createdAt: '2026-12-04T04:00:00.123Z',
      },
    });
    expect(verify).toHaveBeenCalledWith('fictional-token');
    expect(findStaff).toHaveBeenCalledWith(
      expect.objectContaining({ where: { authUserId: claims.sub } }),
    );
    expect(findClaim).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id, assignedAssessorId: staffId } }),
    );
    expect(updateMany).toHaveBeenCalledWith({
      where: {
        id,
        assignedAssessorId: staffId,
        version: 3,
        status: ClaimStatus.ASSESSMENT,
      },
      data: { status: ClaimStatus.DECISION_PENDING, version: 4 },
    });
    expect(createAssessment).toHaveBeenCalledWith({
      data: {
        claimId: id,
        assessorId: staffId,
        findings: input.findings.trim(),
      },
    });
    expect(createHistory).toHaveBeenCalledWith({
      data: {
        claimId: id,
        actorId: staffId,
        claimVersion: 4,
        action: ClaimHistoryAction.ASSESSMENT_COMPLETED,
        fromStatus: ClaimStatus.ASSESSMENT,
        toStatus: ClaimStatus.DECISION_PENDING,
        changes: { assessmentId: assessment.id, findings: assessment.findings },
      },
    });
  });

  it('authenticates before validating the claim UUID or request body', async () => {
    await patch('invalid').send({}).expect(401);
    expect(verify).not.toHaveBeenCalled();
    expect(transaction).not.toHaveBeenCalled();
  });

  it('rejects expired tokens before database lookup', async () => {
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
    'denies a missing or inactive staff profile: %j',
    async (value) => {
      findStaff.mockResolvedValue(value);
      await patch()
        .set('Authorization', 'Bearer fictional-token')
        .send(input)
        .expect(403);
      expect(transaction).not.toHaveBeenCalled();
    },
  );

  it.each([StaffRole.ADMIN, StaffRole.STORE_STAFF, StaffRole.SUPPORT_STAFF])(
    'rejects role %s even with a forged warehouse role query',
    async (role) => {
      findStaff.mockResolvedValue({ ...profile, role });
      await patch()
        .query({ role: 'WAREHOUSE_STAFF', staffId })
        .set('Authorization', 'Bearer fictional-token')
        .send(input)
        .expect(403);
      expect(transaction).not.toHaveBeenCalled();
    },
  );

  it('rejects a malformed UUID before opening a transaction', async () => {
    await patch('invalid')
      .set('Authorization', 'Bearer fictional-token')
      .send(input)
      .expect(400);
    expect(transaction).not.toHaveBeenCalled();
  });

  it.each([
    {},
    { findings: input.findings },
    { expectedVersion: 3 },
    { ...input, expectedVersion: '3' },
    { ...input, expectedVersion: null },
    { ...input, expectedVersion: 0 },
    { ...input, expectedVersion: -1 },
    { ...input, expectedVersion: 1.5 },
    { ...input, expectedVersion: 2_147_483_648 },
    { ...input, actorId: staffId },
    { ...input, assessorId: staffId },
    { ...input, role: 'WAREHOUSE_STAFF' },
    { ...input, status: 'ASSESSMENT' },
    { ...input, claimId: id },
  ])('rejects invalid or server-owned body fields: %j', async (body) => {
    await patch()
      .set('Authorization', 'Bearer fictional-token')
      .send(body)
      .expect(400);
    expect(transaction).not.toHaveBeenCalled();
  });

  it.each([
    { name: 'empty', findings: '' },
    { name: 'whitespace-only', findings: ' \n\t ' },
    { name: 'overlong', findings: 'x'.repeat(4001) },
    { name: 'null', findings: null },
    { name: 'number', findings: 123 },
    { name: 'array', findings: ['Fictional finding'] },
    { name: 'object', findings: {} },
  ])(
    'rejects $name findings before opening a transaction',
    async ({ findings }) => {
      await patch()
        .set('Authorization', 'Bearer fictional-token')
        .send({ ...input, findings })
        .expect(400);
      expect(transaction).not.toHaveBeenCalled();
    },
  );

  it.each([1, 4000])(
    'accepts findings length %s after trimming',
    async (length) => {
      const findings = 'x'.repeat(length);
      const response = await patch()
        .set('Authorization', 'Bearer fictional-token')
        .send({ ...input, findings: `  ${findings} \n` })
        .expect(200);
      expect(response.body.assessment.findings).toBe(findings);
      expect(createAssessment).toHaveBeenCalledWith({
        data: { claimId: id, assessorId: staffId, findings },
      });
    },
  );

  it('returns generic 404 for a missing claim or one outside the current assignment', async () => {
    findClaim.mockResolvedValue(null);
    const response = await patch()
      .set('Authorization', 'Bearer fictional-token')
      .send(input)
      .expect(404);
    expect(response.body.message).toBe('Claim not found');
    expect(updateMany).not.toHaveBeenCalled();
    expect(createHistory).not.toHaveBeenCalled();
  });

  it.each([
    ClaimStatus.SUBMITTED,
    ClaimStatus.DECISION_PENDING,
    ClaimStatus.ACTION_IN_PROGRESS,
    ClaimStatus.RESOLVED,
  ])('returns 409 for %s with a matching version', async (status) => {
    findClaim.mockResolvedValue({ ...claim, status });
    await patch()
      .set('Authorization', 'Bearer fictional-token')
      .send(input)
      .expect(409);
    expect(updateMany).not.toHaveBeenCalled();
    expect(createHistory).not.toHaveBeenCalled();
  });

  it.each(['stale version', 'conditional update', 'version limit'])(
    'returns 409 for a %s conflict without history',
    async (scenario) => {
      let body = input;
      if (scenario === 'stale version')
        findClaim.mockResolvedValue({ ...claim, version: 4 });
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
    },
  );

  it.each([
    'profile',
    'transaction',
    'read',
    'update',
    'assessment',
    'history',
  ])('hides private %s database failures', async (stage) => {
    const failure = new Error('Fictional private database details');
    if (stage === 'profile') findStaff.mockRejectedValue(failure);
    if (stage === 'transaction') transaction.mockRejectedValue(failure);
    if (stage === 'read') findClaim.mockRejectedValue(failure);
    if (stage === 'update') updateMany.mockRejectedValue(failure);
    if (stage === 'assessment') createAssessment.mockRejectedValue(failure);
    if (stage === 'history') createHistory.mockRejectedValue(failure);
    const response = await patch()
      .set('Authorization', 'Bearer fictional-token')
      .send(input)
      .expect(500);
    expect(response.body).toEqual({
      statusCode: 500,
      message: 'Internal server error',
    });
  });

  it('rejects a direct controller call without staff before opening a transaction', async () => {
    await expect(
      app!
        .get(ClaimsController)
        .completeAssessment(id, input, {} as StaffRequest),
    ).rejects.toMatchObject({ status: 401 });
    expect(transaction).not.toHaveBeenCalled();
  });
});

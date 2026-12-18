import 'reflect-metadata';
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  jest,
} from '@jest/globals';
import { Test } from '@nestjs/testing';
import type { TestingModule } from '@nestjs/testing';
import type { StaffAccess } from '../src/auth/staff-access.service.js';
import { ClaimsService } from '../src/claims/claims.service.js';
import { OutboxService } from '../src/automation/outbox.service.js';
import { RETURN_WINDOW_DAYS } from '../src/claims/claim-policy.js';
import { PrismaService } from '../src/database/prisma.service.js';
import {
  ClaimHistoryAction,
  ClaimStatus,
  StaffRole,
} from '../src/generated/prisma/enums.js';

describe('Complete assessment transaction', () => {
  const claimId = '11111111-1111-4111-8111-111111111111';
  const staff: StaffAccess = {
    staffId: '22222222-2222-4222-8222-222222222222',
    role: StaffRole.WAREHOUSE_STAFF,
    storeIds: [],
  };
  const input = {
    expectedVersion: 3,
    findings: 'Fictional charging port damage.',
  };
  const claim = {
    id: claimId,
    status: ClaimStatus.ASSESSMENT as ClaimStatus,
    version: 3,
    assignedAssessorId: staff.staffId,
  };
  const assessment = {
    id: '33333333-3333-4333-8333-333333333333',
    claimId,
    assessorId: staff.staffId,
    findings: input.findings,
    createdAt: new Date('2026-12-04T04:00:00Z'),
  };
  const findFirst = jest.fn<(query: unknown) => Promise<typeof claim | null>>();
  const updateMany = jest.fn<(query: unknown) => Promise<{ count: number }>>();
  const createAssessment =
    jest.fn<(query: unknown) => Promise<typeof assessment>>();
  const createHistory = jest.fn<(query: unknown) => Promise<unknown>>();
  const tx = {
    claim: { findFirst, updateMany },
    assessment: { create: createAssessment },
    claimHistory: { create: createHistory },
  };
  const transaction =
    jest.fn<
      (callback: (client: typeof tx) => Promise<unknown>) => Promise<unknown>
    >();
  let module: TestingModule | undefined;
  let service: ClaimsService;

  beforeEach(async () => {
    module = undefined;
    findFirst.mockReset().mockResolvedValue({ ...claim });
    updateMany.mockReset().mockResolvedValue({ count: 1 });
    createAssessment.mockReset().mockResolvedValue(assessment);
    createHistory.mockReset().mockResolvedValue({});
    transaction
      .mockReset()
      .mockImplementation(async (callback) => callback(tx));
    module = await Test.createTestingModule({
      providers: [
        ClaimsService,
        OutboxService,
        { provide: RETURN_WINDOW_DAYS, useValue: 14 },
        { provide: PrismaService, useValue: { $transaction: transaction } },
      ],
    }).compile();
    service = module.get(ClaimsService);
  });
  afterEach(async () => {
    await module?.close();
  });
  function expectNoWrites() {
    expect(updateMany).not.toHaveBeenCalled();
    expect(createAssessment).not.toHaveBeenCalled();
    expect(createHistory).not.toHaveBeenCalled();
  }

  it.each([1, 3, 2_147_483_646])(
    'saves findings and matching reference-based history at next version from %s',
    async (version) => {
      findFirst.mockResolvedValue({ ...claim, version });
      await expect(
        service.completeAssessment(
          claimId,
          { ...input, expectedVersion: version },
          staff,
        ),
      ).resolves.toEqual({
        ...claim,
        status: ClaimStatus.DECISION_PENDING,
        version: version + 1,
        assessment,
      });
      expect(transaction).toHaveBeenCalledTimes(1);
      expect(findFirst).toHaveBeenCalledWith({
        where: { id: claimId, assignedAssessorId: staff.staffId },
        select: {
          id: true,
          status: true,
          version: true,
          assignedAssessorId: true,
        },
      });
      expect(updateMany).toHaveBeenCalledWith({
        where: {
          id: claimId,
          assignedAssessorId: staff.staffId,
          version,
          status: ClaimStatus.ASSESSMENT,
        },
        data: { status: ClaimStatus.DECISION_PENDING, version: version + 1 },
      });
      expect(createAssessment).toHaveBeenCalledWith({
        data: { claimId, assessorId: staff.staffId, findings: input.findings },
      });
      expect(createHistory).toHaveBeenCalledWith({
        data: {
          claimId,
          actorId: staff.staffId,
          claimVersion: version + 1,
          action: ClaimHistoryAction.ASSESSMENT_COMPLETED,
          fromStatus: claim.status,
          toStatus: ClaimStatus.DECISION_PENDING,
          changes: {
            assessmentId: assessment.id,
            findings: assessment.findings,
          },
        },
      });
      expect(updateMany).toHaveBeenCalledTimes(1);
      expect(createAssessment).toHaveBeenCalledTimes(1);
      expect(createHistory).toHaveBeenCalledTimes(1);
      expect(updateMany.mock.invocationCallOrder[0]).toBeLessThan(
        createAssessment.mock.invocationCallOrder[0]!,
      );
      expect(createAssessment.mock.invocationCallOrder[0]).toBeLessThan(
        createHistory.mock.invocationCallOrder[0]!,
      );
    },
  );

  it.each([
    StaffRole.ADMIN,
    StaffRole.STORE_STAFF,
    StaffRole.SUPPORT_STAFF,
    'UNKNOWN',
  ])('rejects caller role %s before opening a transaction', async (role) => {
    await expect(
      service.completeAssessment(claimId, input, {
        ...staff,
        role,
      } as StaffAccess),
    ).rejects.toMatchObject({ status: 403 });
    expect(transaction).not.toHaveBeenCalled();
    expectNoWrites();
  });

  it('returns generic 404 for a missing or inaccessible claim without writing', async () => {
    findFirst.mockResolvedValue(null);
    await expect(
      service.completeAssessment(claimId, input, staff),
    ).rejects.toMatchObject({ status: 404, message: 'Claim not found' });
    expectNoWrites();
  });

  it.each([2, 4])(
    'rejects mismatched version %s without writing',
    async (expectedVersion) => {
      await expect(
        service.completeAssessment(
          claimId,
          { ...input, expectedVersion },
          staff,
        ),
      ).rejects.toMatchObject({ status: 409 });
      expectNoWrites();
    },
  );

  it.each([
    ClaimStatus.SUBMITTED,
    ClaimStatus.DECISION_PENDING,
    ClaimStatus.ACTION_IN_PROGRESS,
    ClaimStatus.RESOLVED,
  ])('rejects completion from %s without writing', async (status) => {
    findFirst.mockResolvedValue({ ...claim, status });
    await expect(
      service.completeAssessment(claimId, input, staff),
    ).rejects.toMatchObject({
      status: 409,
      message: 'Only claims in assessment can have findings completed',
    });
    expectNoWrites();
  });

  it('rejects version overflow before writing', async () => {
    findFirst.mockResolvedValue({ ...claim, version: 2_147_483_647 });
    await expect(
      service.completeAssessment(
        claimId,
        { ...input, expectedVersion: 2_147_483_647 },
        staff,
      ),
    ).rejects.toMatchObject({
      status: 409,
      message: 'Claim version limit reached',
    });
    expectNoWrites();
  });

  it('does not insert findings or history after a lost conditional update', async () => {
    updateMany.mockResolvedValue({ count: 0 });
    await expect(
      service.completeAssessment(claimId, input, staff),
    ).rejects.toMatchObject({
      status: 409,
      message: 'Claim has changed. Refresh and try again',
    });
    expect(createAssessment).not.toHaveBeenCalled();
    expect(createHistory).not.toHaveBeenCalled();
  });

  it.each(['read', 'update', 'assessment', 'history'])(
    'rejects the transaction callback on a %s failure',
    async (stage) => {
      const failure = new Error('Fictional database failure');
      if (stage === 'read') findFirst.mockRejectedValue(failure);
      if (stage === 'update') updateMany.mockRejectedValue(failure);
      if (stage === 'assessment') createAssessment.mockRejectedValue(failure);
      if (stage === 'history') createHistory.mockRejectedValue(failure);
      await expect(
        service.completeAssessment(claimId, input, staff),
      ).rejects.toBe(failure);
      if (stage === 'read') expect(updateMany).not.toHaveBeenCalled();
      if (stage === 'read' || stage === 'update')
        expect(createAssessment).not.toHaveBeenCalled();
      if (stage !== 'history') expect(createHistory).not.toHaveBeenCalled();
    },
  );
});

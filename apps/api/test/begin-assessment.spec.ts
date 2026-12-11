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

describe('Begin assessment transaction', () => {
  const claimId = '11111111-1111-4111-8111-111111111111';
  const staff: StaffAccess = {
    staffId: '22222222-2222-4222-8222-222222222222',
    role: StaffRole.WAREHOUSE_STAFF,
    storeIds: [],
  };
  const claim = {
    id: claimId,
    status: ClaimStatus.SUBMITTED as ClaimStatus,
    version: 3,
    assignedAssessorId: staff.staffId,
  };
  const findFirst = jest.fn<(query: unknown) => Promise<typeof claim | null>>();
  const updateMany = jest.fn<(query: unknown) => Promise<{ count: number }>>();
  const createHistory = jest.fn<(query: unknown) => Promise<unknown>>();
  const tx = {
    claim: { findFirst, updateMany },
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

  it.each([1, 3, 2_147_483_646])(
    'uses the loaded claim and one next version when beginning from version %s',
    async (version) => {
      findFirst.mockResolvedValue({ ...claim, version });
      await expect(
        service.beginAssessment(claimId, { expectedVersion: version }, staff),
      ).resolves.toEqual({
        ...claim,
        status: ClaimStatus.ASSESSMENT,
        version: version + 1,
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
          status: ClaimStatus.SUBMITTED,
        },
        data: { status: ClaimStatus.ASSESSMENT, version: version + 1 },
      });
      expect(createHistory).toHaveBeenCalledWith({
        data: {
          claimId,
          actorId: staff.staffId,
          claimVersion: version + 1,
          action: ClaimHistoryAction.ASSESSMENT_STARTED,
          fromStatus: claim.status,
          toStatus: ClaimStatus.ASSESSMENT,
          changes: { assignedAssessorId: claim.assignedAssessorId },
        },
      });
      expect(updateMany).toHaveBeenCalledTimes(1);
      expect(createHistory).toHaveBeenCalledTimes(1);
      expect(updateMany.mock.invocationCallOrder[0]).toBeLessThan(
        createHistory.mock.invocationCallOrder[0]!,
      );
    },
  );

  it.each([
    StaffRole.ADMIN,
    StaffRole.STORE_STAFF,
    StaffRole.SUPPORT_STAFF,
    'UNKNOWN',
  ])('rejects %s before opening a transaction', async (role) => {
    await expect(
      service.beginAssessment(claimId, { expectedVersion: 3 }, {
        ...staff,
        role,
      } as StaffAccess),
    ).rejects.toMatchObject({ status: 403 });
    expect(transaction).not.toHaveBeenCalled();
  });

  it('returns a generic 404 for a missing or inaccessible claim without writing', async () => {
    findFirst.mockResolvedValue(null);
    await expect(
      service.beginAssessment(claimId, { expectedVersion: 3 }, staff),
    ).rejects.toMatchObject({ status: 404, message: 'Claim not found' });
    expect(updateMany).not.toHaveBeenCalled();
    expect(createHistory).not.toHaveBeenCalled();
  });

  it.each([2, 4])(
    'rejects mismatched expected version %s without writing',
    async (expectedVersion) => {
      await expect(
        service.beginAssessment(claimId, { expectedVersion }, staff),
      ).rejects.toMatchObject({ status: 409 });
      expect(updateMany).not.toHaveBeenCalled();
      expect(createHistory).not.toHaveBeenCalled();
    },
  );

  it.each([
    ClaimStatus.ASSESSMENT,
    ClaimStatus.DECISION_PENDING,
    ClaimStatus.ACTION_IN_PROGRESS,
    ClaimStatus.RESOLVED,
  ])(
    'rejects %s without creating another assessment-start event',
    async (status) => {
      findFirst.mockResolvedValue({ ...claim, status });
      await expect(
        service.beginAssessment(claimId, { expectedVersion: 3 }, staff),
      ).rejects.toMatchObject({
        status: 409,
        message: 'Only submitted claims can begin assessment',
      });
      expect(updateMany).not.toHaveBeenCalled();
      expect(createHistory).not.toHaveBeenCalled();
    },
  );

  it('rejects version overflow before writing', async () => {
    findFirst.mockResolvedValue({ ...claim, version: 2_147_483_647 });
    await expect(
      service.beginAssessment(
        claimId,
        { expectedVersion: 2_147_483_647 },
        staff,
      ),
    ).rejects.toMatchObject({
      status: 409,
      message: 'Claim version limit reached',
    });
    expect(updateMany).not.toHaveBeenCalled();
    expect(createHistory).not.toHaveBeenCalled();
  });

  it('rejects a lost conditional update without creating history', async () => {
    updateMany.mockResolvedValue({ count: 0 });
    await expect(
      service.beginAssessment(claimId, { expectedVersion: 3 }, staff),
    ).rejects.toMatchObject({
      status: 409,
      message: 'Claim has changed. Refresh and try again',
    });
    expect(createHistory).not.toHaveBeenCalled();
  });

  it.each(['read', 'update', 'history'])(
    'rejects the transaction callback on a %s failure',
    async (stage) => {
      const failure = new Error('Fictional database failure');
      if (stage === 'read') findFirst.mockRejectedValue(failure);
      if (stage === 'update') updateMany.mockRejectedValue(failure);
      if (stage === 'history') createHistory.mockRejectedValue(failure);
      await expect(
        service.beginAssessment(claimId, { expectedVersion: 3 }, staff),
      ).rejects.toBe(failure);
      if (stage === 'read') expect(updateMany).not.toHaveBeenCalled();
      if (stage !== 'history') expect(createHistory).not.toHaveBeenCalled();
    },
  );
});

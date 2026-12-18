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

describe('Assign assessor transaction orchestration', () => {
  const claimId = '11111111-1111-4111-8111-111111111111';
  const assessorId = '22222222-2222-4222-8222-222222222222';
  const previousAssessorId = '33333333-3333-4333-8333-333333333333';
  const admin: StaffAccess = {
    staffId: '44444444-4444-4444-8444-444444444444',
    role: StaffRole.ADMIN,
    storeIds: [],
  };
  const input = { assessorId, expectedVersion: 3 };
  type AssignmentClaim = {
    id: string;
    status: ClaimStatus;
    version: number;
    assignedAssessorId: string | null;
  };
  const claim: AssignmentClaim = {
    id: claimId,
    status: ClaimStatus.SUBMITTED,
    version: 3,
    assignedAssessorId: null,
  };
  const findUnique =
    jest.fn<(query: unknown) => Promise<AssignmentClaim | null>>();
  const findFirst =
    jest.fn<
      (query: unknown) => Promise<{ id: string; displayName: string } | null>
    >();
  const updateMany = jest.fn<(query: unknown) => Promise<{ count: number }>>();
  const createHistory = jest.fn<(query: unknown) => Promise<unknown>>();
  const tx = {
    claim: { findUnique, updateMany },
    staffProfile: { findFirst },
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
    findUnique.mockReset().mockResolvedValue({ ...claim });
    findFirst.mockReset().mockResolvedValue({
      id: assessorId,
      displayName: 'Fictional Warehouse Staff',
    });
    updateMany.mockReset().mockResolvedValue({ count: 1 });
    createHistory.mockReset().mockResolvedValue({});
    transaction
      .mockReset()
      .mockImplementation(async (callback) => callback(tx));
    // Only the callback client has database models, detecting accidental use of this.prisma.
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

  it.each([null, previousAssessorId])(
    'assigns from %s with a conditional version update and matching audit entry',
    async (assignedAssessorId) => {
      findUnique.mockResolvedValue({ ...claim, assignedAssessorId });
      await expect(
        service.assignAssessor(claimId, input, admin),
      ).resolves.toEqual({
        ...claim,
        assignedAssessorId: assessorId,
        version: 4,
      });
      expect(transaction).toHaveBeenCalledTimes(1);
      expect(findUnique).toHaveBeenCalledWith({
        where: { id: claimId },
        select: {
          id: true,
          status: true,
          version: true,
          assignedAssessorId: true,
        },
      });
      expect(findFirst).toHaveBeenCalledWith({
        where: {
          id: assessorId,
          role: StaffRole.WAREHOUSE_STAFF,
          isActive: true,
        },
        select: { id: true, displayName: true },
      });
      expect(updateMany).toHaveBeenCalledTimes(1);
      expect(updateMany).toHaveBeenCalledWith({
        where: { id: claimId, version: 3, status: ClaimStatus.SUBMITTED },
        data: { assignedAssessorId: assessorId, version: 4 },
      });
      expect(createHistory).toHaveBeenCalledTimes(1);
      expect(createHistory).toHaveBeenCalledWith({
        data: {
          claimId,
          actorId: admin.staffId,
          claimVersion: 4,
          action: ClaimHistoryAction.ASSESSOR_ASSIGNED,
          fromStatus: ClaimStatus.SUBMITTED,
          toStatus: ClaimStatus.SUBMITTED,
          changes: {
            previousAssessorId: assignedAssessorId,
            assignedAssessorId: assessorId,
          },
        },
      });
      expect(updateMany.mock.invocationCallOrder[0]).toBeLessThan(
        createHistory.mock.invocationCallOrder[0]!,
      );
    },
  );

  it.each([
    StaffRole.STORE_STAFF,
    StaffRole.WAREHOUSE_STAFF,
    StaffRole.SUPPORT_STAFF,
    'UNKNOWN',
  ])('rejects caller role %s before opening a transaction', async (role) => {
    await expect(
      service.assignAssessor(claimId, input, { ...admin, role } as StaffAccess),
    ).rejects.toMatchObject({ status: 403 });
    expect(transaction).not.toHaveBeenCalled();
  });

  it('rejects a missing claim without querying the target or writing', async () => {
    findUnique.mockResolvedValue(null);
    await expect(
      service.assignAssessor(claimId, input, admin),
    ).rejects.toMatchObject({ status: 404, message: 'Claim not found' });
    expect(findFirst).not.toHaveBeenCalled();
    expect(updateMany).not.toHaveBeenCalled();
    expect(createHistory).not.toHaveBeenCalled();
  });

  it.each([2, 4])(
    'rejects expected version %s even for an unchanged assessor',
    async (expectedVersion) => {
      findUnique.mockResolvedValue({
        ...claim,
        assignedAssessorId: assessorId,
      });
      await expect(
        service.assignAssessor(claimId, { ...input, expectedVersion }, admin),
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
  ])('rejects %s even for an unchanged assessor', async (status) => {
    findUnique.mockResolvedValue({
      ...claim,
      status,
      assignedAssessorId: assessorId,
    });
    await expect(
      service.assignAssessor(claimId, input, admin),
    ).rejects.toMatchObject({
      status: 409,
      message: 'Only submitted claims can be assigned',
    });
    expect(updateMany).not.toHaveBeenCalled();
    expect(createHistory).not.toHaveBeenCalled();
  });

  it('rejects an ineligible target even when already assigned', async () => {
    findUnique.mockResolvedValue({ ...claim, assignedAssessorId: assessorId });
    findFirst.mockResolvedValue(null);
    await expect(
      service.assignAssessor(claimId, input, admin),
    ).rejects.toMatchObject({
      status: 404,
      message: 'Active warehouse assessor not found',
    });
    expect(updateMany).not.toHaveBeenCalled();
    expect(createHistory).not.toHaveBeenCalled();
  });

  it.each([3, 2_147_483_647])(
    'returns the unchanged claim at version %s without writes',
    async (version) => {
      const record = { ...claim, version, assignedAssessorId: assessorId };
      findUnique.mockResolvedValue(record);
      await expect(
        service.assignAssessor(
          claimId,
          { ...input, expectedVersion: version },
          admin,
        ),
      ).resolves.toEqual(record);
      expect(findFirst).toHaveBeenCalledTimes(1);
      expect(updateMany).not.toHaveBeenCalled();
      expect(createHistory).not.toHaveBeenCalled();
    },
  );

  it('rejects a changed assignment when the version cannot be incremented', async () => {
    findUnique.mockResolvedValue({ ...claim, version: 2_147_483_647 });
    await expect(
      service.assignAssessor(
        claimId,
        { ...input, expectedVersion: 2_147_483_647 },
        admin,
      ),
    ).rejects.toMatchObject({
      status: 409,
      message: 'Claim version limit reached',
    });
    expect(updateMany).not.toHaveBeenCalled();
    expect(createHistory).not.toHaveBeenCalled();
  });

  it('reports a conflict without history when the conditional update loses a race', async () => {
    updateMany.mockResolvedValue({ count: 0 });
    await expect(
      service.assignAssessor(claimId, input, admin),
    ).rejects.toMatchObject({
      status: 409,
      message: 'Claim has changed. Refresh and try again',
    });
    expect(createHistory).not.toHaveBeenCalled();
  });

  it('propagates update failures without writing history', async () => {
    const failure = new Error('Fictional update failure');
    updateMany.mockRejectedValue(failure);
    await expect(service.assignAssessor(claimId, input, admin)).rejects.toBe(
      failure,
    );
    expect(createHistory).not.toHaveBeenCalled();
  });

  it('rejects the transaction callback if history creation fails', async () => {
    const failure = new Error('Fictional history failure');
    createHistory.mockRejectedValue(failure);
    await expect(service.assignAssessor(claimId, input, admin)).rejects.toBe(
      failure,
    );
    expect(updateMany).toHaveBeenCalledTimes(1);
  });
});

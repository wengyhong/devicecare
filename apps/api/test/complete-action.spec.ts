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
  DecisionOutcome,
  StaffRole,
} from '../src/generated/prisma/enums.js';

describe('Complete action transaction', () => {
  const claimId = '11111111-1111-4111-8111-111111111111';
  const admin: StaffAccess = {
    staffId: '22222222-2222-4222-8222-222222222222',
    role: StaffRole.ADMIN,
    storeIds: [],
  };
  const instant = new Date('2026-12-04T04:00:00.123Z');
  type ActionClaim = Awaited<
    ReturnType<ClaimsService['findClaimForActionCompletion']>
  >;
  const claim: ActionClaim = {
    id: claimId,
    status: ClaimStatus.ACTION_IN_PROGRESS,
    version: 6,
    assignedAssessorId: admin.staffId,
    resolvedAt: null,
    decision: {
      id: '33333333-3333-4333-8333-333333333333',
      outcome: DecisionOutcome.REPAIR,
    },
  };
  const input = {
    expectedVersion: 6,
    completionDetails: 'Fictional repair completed.\nDevice passed checks.',
  };
  const findFirst = jest.fn<(query: unknown) => Promise<ActionClaim | null>>();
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
    findFirst.mockReset().mockResolvedValue(claim);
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
    jest.useRealTimers();
    await module?.close();
  });
  function expectNoWrites() {
    expect(updateMany).not.toHaveBeenCalled();
    expect(createHistory).not.toHaveBeenCalled();
  }

  for (const role of [StaffRole.ADMIN, StaffRole.WAREHOUSE_STAFF]) {
    it.each([DecisionOutcome.REPAIR, DecisionOutcome.REPLACEMENT])(
      `resolves %s as ${role} with matching resolution and history`,
      async (outcome) => {
        jest.useFakeTimers({ now: instant });
        findFirst.mockResolvedValue({
          ...claim,
          decision: { ...claim.decision!, outcome },
        });
        await expect(
          service.completeAction(claimId, input, { ...admin, role }),
        ).resolves.toEqual({
          id: claimId,
          status: ClaimStatus.RESOLVED,
          version: 7,
          resolvedAt: instant,
        });
        expect(transaction).toHaveBeenCalledTimes(1);
        expect(findFirst).toHaveBeenCalledWith(
          expect.objectContaining({
            where: {
              id: claimId,
              ...(role === StaffRole.WAREHOUSE_STAFF
                ? { assignedAssessorId: admin.staffId }
                : {}),
            },
          }),
        );
        expect(updateMany).toHaveBeenCalledWith({
          where: {
            id: claimId,
            version: 6,
            status: ClaimStatus.ACTION_IN_PROGRESS,
            resolvedAt: null,
            ...(role === StaffRole.WAREHOUSE_STAFF
              ? { assignedAssessorId: admin.staffId }
              : {}),
          },
          data: {
            status: ClaimStatus.RESOLVED,
            version: 7,
            resolvedAt: instant,
          },
        });
        expect(createHistory).toHaveBeenCalledWith({
          data: {
            claimId,
            actorId: admin.staffId,
            claimVersion: 7,
            action: ClaimHistoryAction.ACTION_COMPLETED,
            fromStatus: claim.status,
            toStatus: ClaimStatus.RESOLVED,
            changes: {
              decisionId: claim.decision!.id,
              outcome,
              completionDetails: input.completionDetails,
              resolvedAt: instant.toISOString(),
            },
          },
        });
        expect(updateMany).toHaveBeenCalledTimes(1);
        expect(createHistory).toHaveBeenCalledTimes(1);
        expect(updateMany.mock.invocationCallOrder[0]).toBeLessThan(
          createHistory.mock.invocationCallOrder[0]!,
        );
      },
    );
  }
  it.each([StaffRole.STORE_STAFF, StaffRole.SUPPORT_STAFF, 'UNKNOWN'])(
    'denies %s before opening a transaction',
    async (role) => {
      await expect(
        service.completeAction(claimId, input, {
          ...admin,
          role,
        } as StaffAccess),
      ).rejects.toMatchObject({ status: 403 });
      expect(transaction).not.toHaveBeenCalled();
      expect(findFirst).not.toHaveBeenCalled();
      expectNoWrites();
    },
  );
  it('rejects missing or out-of-scope claims without writes', async () => {
    findFirst.mockResolvedValue(null);
    await expect(
      service.completeAction(claimId, input, admin),
    ).rejects.toMatchObject({ status: 404 });
    expectNoWrites();
  });
  it.each([5, 7])(
    'rejects mismatched version %s without writes',
    async (expectedVersion) => {
      await expect(
        service.completeAction(claimId, { ...input, expectedVersion }, admin),
      ).rejects.toMatchObject({ status: 409 });
      expectNoWrites();
    },
  );
  it.each([
    ClaimStatus.SUBMITTED,
    ClaimStatus.ASSESSMENT,
    ClaimStatus.DECISION_PENDING,
    ClaimStatus.RESOLVED,
  ])('rejects %s without writes', async (status) => {
    findFirst.mockResolvedValue({ ...claim, status });
    await expect(
      service.completeAction(claimId, input, admin),
    ).rejects.toMatchObject({ status: 409 });
    expectNoWrites();
  });
  it.each([null, { id: 'decision-id', outcome: DecisionOutcome.REJECTION }])(
    'rejects invalid decision %j without writes',
    async (decision) => {
      findFirst.mockResolvedValue({ ...claim, decision });
      await expect(
        service.completeAction(claimId, input, admin),
      ).rejects.toMatchObject({ status: 409 });
      expectNoWrites();
    },
  );
  it('rejects an existing resolution timestamp', async () => {
    findFirst.mockResolvedValue({ ...claim, resolvedAt: instant });
    await expect(
      service.completeAction(claimId, input, admin),
    ).rejects.toMatchObject({ status: 409 });
    expectNoWrites();
  });
  it('rejects version overflow before writes', async () => {
    findFirst.mockResolvedValue({ ...claim, version: 2_147_483_647 });
    await expect(
      service.completeAction(
        claimId,
        { ...input, expectedVersion: 2_147_483_647 },
        admin,
      ),
    ).rejects.toMatchObject({
      status: 409,
      message: 'Claim version limit reached',
    });
    expectNoWrites();
  });
  it.each([0, 2])(
    'does not append history after a conditional update count of %s',
    async (count) => {
      updateMany.mockResolvedValue({ count });
      await expect(
        service.completeAction(claimId, input, admin),
      ).rejects.toMatchObject({ status: 409 });
      expect(createHistory).not.toHaveBeenCalled();
    },
  );
  it.each(['read', 'update', 'history', 'transaction'])(
    'propagates a %s failure',
    async (stage) => {
      const failure = new Error('Fictional database failure');
      if (stage === 'read') findFirst.mockRejectedValue(failure);
      if (stage === 'update') updateMany.mockRejectedValue(failure);
      if (stage === 'history') createHistory.mockRejectedValue(failure);
      if (stage === 'transaction') transaction.mockRejectedValue(failure);
      await expect(service.completeAction(claimId, input, admin)).rejects.toBe(
        failure,
      );
      if (stage === 'read' || stage === 'transaction') expectNoWrites();
      if (stage === 'update') expect(createHistory).not.toHaveBeenCalled();
    },
  );
});

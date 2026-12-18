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
import type { RecordDecisionInput } from '../src/claims/record-decision.schema.js';
import { PrismaService } from '../src/database/prisma.service.js';
import {
  ClaimHistoryAction,
  ClaimStatus,
  DecisionOutcome,
  StaffRole,
} from '../src/generated/prisma/enums.js';

describe('Record decision transaction', () => {
  const claimId = '11111111-1111-4111-8111-111111111111';
  const admin: StaffAccess = {
    staffId: '22222222-2222-4222-8222-222222222222',
    role: StaffRole.ADMIN,
    storeIds: [],
  };
  const instant = new Date('2026-12-04T04:00:00.123Z');
  type DecisionClaim = {
    id: string;
    status: ClaimStatus;
    version: number;
    assessment: { id: string } | null;
    decision: { id: string } | null;
    purchaseRecordId: string;
  };
  const claim: DecisionClaim = {
    id: claimId,
    status: ClaimStatus.DECISION_PENDING,
    version: 5,
    assessment: { id: '33333333-3333-4333-8333-333333333333' },
    decision: null,
    purchaseRecordId: '88888888-8888-4888-8888-888888888888',
  };
  type DecisionData = {
    claimId: string;
    decidedById: string;
    outcome: DecisionOutcome;
    rejectionReason: string | null;
  };
  const decisionId = '44444444-4444-4444-8444-444444444444';
  const input: RecordDecisionInput = {
    expectedVersion: 5,
    outcome: DecisionOutcome.REPAIR,
  };
  const purchase = { storeId: '77777777-7777-4777-8777-777777777777' };
  const findPurchase = jest.fn<(query: unknown) => Promise<typeof purchase>>();
  const findUnique =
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
    claim: { findUnique, updateMany },
    decision: { create: createDecision },
    purchaseRecord: { findUniqueOrThrow: findPurchase },
    claimHistory: { create: createHistory },
    outboxEvent: { create: createOutbox },
  };
  const transaction =
    jest.fn<
      (callback: (client: typeof tx) => Promise<unknown>) => Promise<unknown>
    >();
  let module: TestingModule | undefined;
  let service: ClaimsService;

  beforeEach(async () => {
    module = undefined;
    findPurchase.mockReset().mockResolvedValue(purchase);
    findUnique.mockReset().mockResolvedValue({ ...claim });
    updateMany.mockReset().mockResolvedValue({ count: 1 });
    createDecision.mockReset().mockImplementation(async ({ data }) => ({
      ...data,
      id: decisionId,
      createdAt: instant,
    }));
    createOutbox.mockReset().mockResolvedValue({});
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
    expect(createOutbox).not.toHaveBeenCalled();
    expect(updateMany).not.toHaveBeenCalled();
    expect(createDecision).not.toHaveBeenCalled();
    expect(createHistory).not.toHaveBeenCalled();
  }

  const cases: {
    input: RecordDecisionInput;
    status: ClaimStatus;
    reason: string | null;
    resolvedAt: Date | null;
  }[] = [
    {
      input,
      status: ClaimStatus.ACTION_IN_PROGRESS,
      reason: null,
      resolvedAt: null,
    },
    {
      input: { expectedVersion: 5, outcome: DecisionOutcome.REPLACEMENT },
      status: ClaimStatus.ACTION_IN_PROGRESS,
      reason: null,
      resolvedAt: null,
    },
    {
      input: {
        expectedVersion: 5,
        outcome: DecisionOutcome.REJECTION,
        rejectionReason: 'Fictional policy excludes accidental damage.',
      },
      status: ClaimStatus.RESOLVED,
      reason: 'Fictional policy excludes accidental damage.',
      resolvedAt: instant,
    },
  ];
  it.each(cases)(
    'records $input.outcome with the correct status, resolution and reference-based audit',
    async ({ input, status, reason, resolvedAt }) => {
      jest.useFakeTimers({ now: instant });
      const decision = {
        id: decisionId,
        claimId,
        decidedById: admin.staffId,
        outcome: input.outcome,
        rejectionReason: reason,
        createdAt: instant,
      };
      await expect(
        service.recordDecision(claimId, input, admin),
      ).resolves.toEqual({
        id: claimId,
        status,
        version: 6,
        resolvedAt,
        decision,
      });
      expect(transaction).toHaveBeenCalledTimes(1);
      expect(findUnique).toHaveBeenCalledWith({
        where: { id: claimId },
        select: {
          id: true,
          status: true,
          version: true,
          assessment: { select: { id: true } },
          decision: { select: { id: true } },
          purchaseRecordId: true,
        },
      });
      expect(updateMany).toHaveBeenCalledWith({
        where: {
          id: claimId,
          version: 5,
          status: ClaimStatus.DECISION_PENDING,
        },
        data: { status, version: 6, resolvedAt },
      });
      expect(createDecision).toHaveBeenCalledWith({
        data: {
          claimId,
          decidedById: admin.staffId,
          outcome: input.outcome,
          rejectionReason: reason,
        },
      });
      expect(createHistory).toHaveBeenCalledWith({
        data: {
          claimId,
          actorId: admin.staffId,
          claimVersion: 6,
          action: ClaimHistoryAction.DECISION_RECORDED,
          fromStatus: claim.status,
          toStatus: status,
          changes: {
            decisionId,
            outcome: decision.outcome,
            rejectionReason: decision.rejectionReason,
            resolvedAt: resolvedAt?.toISOString() ?? null,
          },
        },
      });
      expect(createOutbox).toHaveBeenCalledTimes(1);
      expect(createOutbox).toHaveBeenCalledWith({
        data: {
          claimId,
          eventType: 'decision.recorded',
          schemaVersion: 1,
          payload: {
            storeId: purchase.storeId,
            decisionId,
            outcome: decision.outcome,
          },
          deduplicationKey: `decision.recorded:${decisionId}`,
          occurredAt: decision.createdAt,
        },
      });
      expect(createHistory.mock.invocationCallOrder[0]).toBeLessThan(
        createOutbox.mock.invocationCallOrder[0]!,
      );
      expect(updateMany).toHaveBeenCalledTimes(1);
      expect(createDecision).toHaveBeenCalledTimes(1);
      expect(createHistory).toHaveBeenCalledTimes(1);
      expect(updateMany.mock.invocationCallOrder[0]).toBeLessThan(
        createDecision.mock.invocationCallOrder[0]!,
      );
      expect(createDecision.mock.invocationCallOrder[0]).toBeLessThan(
        createHistory.mock.invocationCallOrder[0]!,
      );
    },
  );

  it.each([
    StaffRole.STORE_STAFF,
    StaffRole.WAREHOUSE_STAFF,
    StaffRole.SUPPORT_STAFF,
    'UNKNOWN',
  ])('denies role %s before opening a transaction', async (role) => {
    await expect(
      service.recordDecision(claimId, input, { ...admin, role } as StaffAccess),
    ).rejects.toMatchObject({ status: 403 });
    expect(transaction).not.toHaveBeenCalled();
    expectNoWrites();
  });
  it('returns 404 for a missing claim without writing', async () => {
    findUnique.mockResolvedValue(null);
    await expect(
      service.recordDecision(claimId, input, admin),
    ).rejects.toMatchObject({ status: 404 });
    expectNoWrites();
  });
  it.each([4, 6])(
    'rejects mismatched version %s without writing',
    async (expectedVersion) => {
      await expect(
        service.recordDecision(claimId, { ...input, expectedVersion }, admin),
      ).rejects.toMatchObject({ status: 409 });
      expectNoWrites();
    },
  );
  it.each([
    ClaimStatus.SUBMITTED,
    ClaimStatus.ASSESSMENT,
    ClaimStatus.ACTION_IN_PROGRESS,
    ClaimStatus.RESOLVED,
  ])('rejects status %s without writing', async (status) => {
    findUnique.mockResolvedValue({ ...claim, status });
    await expect(
      service.recordDecision(claimId, input, admin),
    ).rejects.toMatchObject({ status: 409 });
    expectNoWrites();
  });
  it('requires the completed assessment without writing', async () => {
    findUnique.mockResolvedValue({ ...claim, assessment: null });
    await expect(
      service.recordDecision(claimId, input, admin),
    ).rejects.toMatchObject({
      status: 409,
      message: 'A completed assessment is required before recording a decision',
    });
    expectNoWrites();
  });
  it('does not replace an existing decision', async () => {
    findUnique.mockResolvedValue({ ...claim, decision: { id: decisionId } });
    await expect(
      service.recordDecision(claimId, input, admin),
    ).rejects.toMatchObject({
      status: 409,
      message: 'A decision has already been recorded',
    });
    expectNoWrites();
  });
  it('rejects version overflow before writing', async () => {
    findUnique.mockResolvedValue({ ...claim, version: 2_147_483_647 });
    await expect(
      service.recordDecision(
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
  it('does not save a decision or history after losing the conditional update', async () => {
    updateMany.mockResolvedValue({ count: 0 });
    await expect(
      service.recordDecision(claimId, input, admin),
    ).rejects.toMatchObject({ status: 409 });
    expect(createDecision).not.toHaveBeenCalled();
    expect(createHistory).not.toHaveBeenCalled();
  });
  it.each(['read', 'purchase', 'update', 'decision', 'history', 'outbox'])(
    'rejects the transaction callback on a %s failure',
    async (stage) => {
      const failure = new Error('Fictional database failure');
      if (stage === 'outbox') createOutbox.mockRejectedValue(failure);
      if (stage === 'purchase') findPurchase.mockRejectedValue(failure);
      if (stage === 'read') findUnique.mockRejectedValue(failure);
      if (stage === 'update') updateMany.mockRejectedValue(failure);
      if (stage === 'decision') createDecision.mockRejectedValue(failure);
      if (stage === 'history') createHistory.mockRejectedValue(failure);
      await expect(service.recordDecision(claimId, input, admin)).rejects.toBe(
        failure,
      );
      if (stage === 'read' || stage === 'purchase')
        expect(updateMany).not.toHaveBeenCalled();
      if (stage === 'read' || stage === 'purchase' || stage === 'update')
        expect(createDecision).not.toHaveBeenCalled();
      if (stage !== 'history' && stage !== 'outbox')
        expect(createHistory).not.toHaveBeenCalled();
      if (stage !== 'outbox') expect(createOutbox).not.toHaveBeenCalled();
    },
  );
});

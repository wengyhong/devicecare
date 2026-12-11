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
  ClaimStatus,
  DecisionOutcome,
  StaffRole,
} from '../src/generated/prisma/enums.js';
import type { Prisma } from '../src/generated/prisma/client.js';

describe('Claim eligibility for action completion', () => {
  const claimId = '11111111-1111-4111-8111-111111111111';
  const admin: StaffAccess = {
    staffId: '22222222-2222-4222-8222-222222222222',
    role: StaffRole.ADMIN,
    storeIds: [],
  };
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
  const select = {
    id: true,
    status: true,
    version: true,
    assignedAssessorId: true,
    resolvedAt: true,
    decision: { select: { id: true, outcome: true } },
  };
  const findFirst = jest.fn<(query: unknown) => Promise<ActionClaim | null>>();
  let module: TestingModule | undefined;
  let service: ClaimsService;

  beforeEach(async () => {
    module = undefined;
    findFirst.mockReset().mockResolvedValue(claim);
    module = await Test.createTestingModule({
      providers: [
        ClaimsService,
        OutboxService,
        { provide: RETURN_WINDOW_DAYS, useValue: 14 },
        { provide: PrismaService, useValue: { claim: { findFirst } } },
      ],
    }).compile();
    service = module.get(ClaimsService);
  });
  afterEach(async () => {
    await module?.close();
  });

  it.each([StaffRole.ADMIN, StaffRole.WAREHOUSE_STAFF])(
    'scopes the lookup for %s',
    async (role) => {
      const staff = { ...admin, role };
      await expect(
        service.findClaimForActionCompletion(claimId, 6, staff),
      ).resolves.toBe(claim);
      expect(findFirst).toHaveBeenCalledTimes(1);
      expect(findFirst).toHaveBeenCalledWith({
        where: {
          id: claimId,
          ...(role === StaffRole.WAREHOUSE_STAFF
            ? { assignedAssessorId: staff.staffId }
            : {}),
        },
        select,
      });
    },
  );

  it.each([StaffRole.STORE_STAFF, StaffRole.SUPPORT_STAFF, 'UNKNOWN'])(
    'denies %s before querying',
    async (role) => {
      await expect(
        service.findClaimForActionCompletion(claimId, 6, {
          ...admin,
          role,
        } as StaffAccess),
      ).rejects.toMatchObject({ status: 403 });
      expect(findFirst).not.toHaveBeenCalled();
    },
  );

  it.each([StaffRole.ADMIN, StaffRole.WAREHOUSE_STAFF])(
    'returns a generic 404 for missing or out-of-scope claims for %s',
    async (role) => {
      findFirst.mockResolvedValue(null);
      await expect(
        service.findClaimForActionCompletion(claimId, 6, { ...admin, role }),
      ).rejects.toMatchObject({ status: 404, message: 'Claim not found' });
    },
  );

  it.each([5, 7])(
    'rejects mismatched version %s before checking workflow state',
    async (version) => {
      findFirst.mockResolvedValue({ ...claim, status: ClaimStatus.RESOLVED });
      await expect(
        service.findClaimForActionCompletion(claimId, version, admin),
      ).rejects.toMatchObject({
        status: 409,
        message: 'Claim has changed. Refresh and try again',
      });
    },
  );

  it.each([
    ClaimStatus.SUBMITTED,
    ClaimStatus.ASSESSMENT,
    ClaimStatus.DECISION_PENDING,
    ClaimStatus.RESOLVED,
  ])('rejects status %s', async (status) => {
    findFirst.mockResolvedValue({ ...claim, status });
    await expect(
      service.findClaimForActionCompletion(claimId, 6, admin),
    ).rejects.toMatchObject({
      status: 409,
      message: 'Only claims with an action in progress can be completed',
    });
  });

  it.each([DecisionOutcome.REPAIR, DecisionOutcome.REPLACEMENT])(
    'accepts the recorded %s decision',
    async (outcome) => {
      const record = {
        ...claim,
        decision: { id: claim.decision!.id, outcome },
      };
      findFirst.mockResolvedValue(record);
      await expect(
        service.findClaimForActionCompletion(claimId, 6, admin),
      ).resolves.toBe(record);
    },
  );

  it.each([null, { id: 'decision-id', outcome: DecisionOutcome.REJECTION }])(
    'rejects a missing or rejection decision %j',
    async (decision) => {
      findFirst.mockResolvedValue({ ...claim, decision });
      await expect(
        service.findClaimForActionCompletion(claimId, 6, admin),
      ).rejects.toMatchObject({
        status: 409,
        message:
          'A repair or replacement decision is required before completing an action',
      });
    },
  );

  it('rejects an already resolved timestamp even with Action In Progress status', async () => {
    findFirst.mockResolvedValue({ ...claim, resolvedAt: new Date() });
    await expect(
      service.findClaimForActionCompletion(claimId, 6, admin),
    ).rejects.toMatchObject({
      status: 409,
      message: 'Claim has already been resolved',
    });
  });

  it('allows admins to complete an unassigned claim independently of store assignments', async () => {
    findFirst.mockResolvedValue({ ...claim, assignedAssessorId: null });
    await expect(
      service.findClaimForActionCompletion(claimId, 6, {
        ...admin,
        storeIds: ['other-store'],
      }),
    ).resolves.toMatchObject({ assignedAssessorId: null });
    expect(findFirst).toHaveBeenCalledWith({ where: { id: claimId }, select });
  });

  it('uses the supplied transaction client and its loaded version', async () => {
    const transactionFindFirst = jest
      .fn<(query: unknown) => Promise<ActionClaim | null>>()
      .mockResolvedValue({ ...claim, version: 7 });
    const tx = {
      claim: { findFirst: transactionFindFirst },
    } as unknown as Prisma.TransactionClient;
    await expect(
      service.findClaimForActionCompletion(claimId, 7, admin, tx),
    ).resolves.toMatchObject({ version: 7 });
    expect(transactionFindFirst).toHaveBeenCalledWith({
      where: { id: claimId },
      select,
    });
    expect(findFirst).not.toHaveBeenCalled();
  });

  it('validates the transaction result without falling back to the default client', async () => {
    const transactionFindFirst = jest
      .fn<(query: unknown) => Promise<ActionClaim | null>>()
      .mockResolvedValue({ ...claim, decision: null });
    const tx = {
      claim: { findFirst: transactionFindFirst },
    } as unknown as Prisma.TransactionClient;
    await expect(
      service.findClaimForActionCompletion(claimId, 6, admin, tx),
    ).rejects.toMatchObject({ status: 409 });
    expect(findFirst).not.toHaveBeenCalled();
  });

  it('propagates database failures', async () => {
    const failure = new Error('Fictional database failure');
    findFirst.mockRejectedValue(failure);
    await expect(
      service.findClaimForActionCompletion(claimId, 6, admin),
    ).rejects.toBe(failure);
  });
});

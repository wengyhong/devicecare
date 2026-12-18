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
import { ClaimStatus, StaffRole } from '../src/generated/prisma/enums.js';
import type { Prisma } from '../src/generated/prisma/client.js';

describe('Claim eligibility for recording a decision', () => {
  const claimId = '11111111-1111-4111-8111-111111111111';
  const admin: StaffAccess = {
    staffId: '22222222-2222-4222-8222-222222222222',
    role: StaffRole.ADMIN,
    storeIds: [],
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
    id: claimId,
    status: ClaimStatus.DECISION_PENDING,
    version: 5,
    assessment: { id: '33333333-3333-4333-8333-333333333333' },
    decision: null,
    purchaseRecordId: '88888888-8888-4888-8888-888888888888',
  };
  const eligibleClaim = {
    id: claim.id,
    status: claim.status,
    version: claim.version,
    assessment: claim.assessment,
    decision: claim.decision,
    purchaseRecord: { storeId: '77777777-7777-4777-8777-777777777777' },
  };
  const query = {
    where: { id: claimId },
    select: {
      id: true,
      status: true,
      version: true,
      assessment: { select: { id: true } },
      decision: { select: { id: true } },
      purchaseRecordId: true,
    },
  };
  const purchase = { storeId: '77777777-7777-4777-8777-777777777777' };
  const findPurchase = jest.fn<(query: unknown) => Promise<typeof purchase>>();
  const findUnique =
    jest.fn<(query: unknown) => Promise<DecisionClaim | null>>();
  let module: TestingModule | undefined;
  let service: ClaimsService;

  beforeEach(async () => {
    module = undefined;
    findPurchase.mockReset().mockResolvedValue(purchase);
    findUnique.mockReset().mockResolvedValue({ ...claim });
    module = await Test.createTestingModule({
      providers: [
        ClaimsService,
        OutboxService,
        { provide: RETURN_WINDOW_DAYS, useValue: 14 },
        {
          provide: PrismaService,
          useValue: {
            claim: { findUnique },
            purchaseRecord: { findUniqueOrThrow: findPurchase },
          },
        },
      ],
    }).compile();
    service = module.get(ClaimsService);
  });
  afterEach(async () => {
    await module?.close();
  });

  it.each([
    { storeIds: [] },
    { storeIds: ['44444444-4444-4444-8444-444444444444'] },
  ])(
    'allows an admin independently of store assignments %j and selects only decision prerequisites',
    async ({ storeIds }) => {
      await expect(
        service.findClaimForDecision(claimId, 5, { ...admin, storeIds }),
      ).resolves.toEqual(eligibleClaim);
      expect(findUnique).toHaveBeenCalledTimes(1);
      expect(findUnique).toHaveBeenCalledWith(query);
      expect(findPurchase).toHaveBeenCalledWith({
        where: { id: claim.purchaseRecordId },
        select: { storeId: true },
      });
    },
  );

  it.each([
    StaffRole.STORE_STAFF,
    StaffRole.WAREHOUSE_STAFF,
    StaffRole.SUPPORT_STAFF,
    'UNKNOWN',
  ])('denies role %s before querying', async (role) => {
    await expect(
      service.findClaimForDecision(claimId, 5, {
        ...admin,
        role,
      } as StaffAccess),
    ).rejects.toMatchObject({ status: 403 });
    expect(findUnique).not.toHaveBeenCalled();
    expect(findPurchase).not.toHaveBeenCalled();
  });

  it('returns 404 for a missing claim', async () => {
    findUnique.mockResolvedValue(null);
    await expect(
      service.findClaimForDecision(claimId, 5, admin),
    ).rejects.toMatchObject({ status: 404, message: 'Claim not found' });
  });

  it.each([4, 6])(
    'rejects mismatched expected version %s',
    async (expectedVersion) => {
      await expect(
        service.findClaimForDecision(claimId, expectedVersion, admin),
      ).rejects.toMatchObject({
        status: 409,
        message: 'Claim has changed. Refresh and try again',
      });
    },
  );

  it.each([
    ClaimStatus.SUBMITTED,
    ClaimStatus.ASSESSMENT,
    ClaimStatus.ACTION_IN_PROGRESS,
    ClaimStatus.RESOLVED,
  ])(
    'rejects a decision while %s even at the current version',
    async (status) => {
      findUnique.mockResolvedValue({ ...claim, status });
      await expect(
        service.findClaimForDecision(claimId, 5, admin),
      ).rejects.toMatchObject({
        status: 409,
        message: 'Only decision-pending claims can receive a decision',
      });
    },
  );

  it('requires a completed assessment even when status is Decision Pending', async () => {
    findUnique.mockResolvedValue({ ...claim, assessment: null });
    await expect(
      service.findClaimForDecision(claimId, 5, admin),
    ).rejects.toMatchObject({
      status: 409,
      message: 'A completed assessment is required before recording a decision',
    });
  });

  it('rejects an already-recorded decision', async () => {
    findUnique.mockResolvedValue({
      ...claim,
      decision: { id: '55555555-5555-4555-8555-555555555555' },
    });
    await expect(
      service.findClaimForDecision(claimId, 5, admin),
    ).rejects.toMatchObject({
      status: 409,
      message: 'A decision has already been recorded',
    });
  });

  it('uses the supplied transaction client and its claim version', async () => {
    const transactionFindPurchase = jest
      .fn<(query: unknown) => Promise<typeof purchase>>()
      .mockResolvedValue(purchase);
    const transactionFindUnique = jest
      .fn<(query: unknown) => Promise<DecisionClaim | null>>()
      .mockResolvedValue({ ...claim, version: 6 });
    const tx = {
      claim: { findUnique: transactionFindUnique },
      purchaseRecord: { findUniqueOrThrow: transactionFindPurchase },
    } as unknown as Prisma.TransactionClient;
    await expect(
      service.findClaimForDecision(claimId, 6, admin, tx),
    ).resolves.toEqual({ ...eligibleClaim, version: 6 });
    expect(transactionFindUnique).toHaveBeenCalledWith(query);
    expect(transactionFindPurchase).toHaveBeenCalledWith({
      where: { id: claim.purchaseRecordId },
      select: { storeId: true },
    });
    expect(findPurchase).not.toHaveBeenCalled();
    expect(findUnique).not.toHaveBeenCalled();
  });

  it('validates prerequisites from the transaction result without falling back to the default client', async () => {
    const transactionFindUnique = jest
      .fn<(query: unknown) => Promise<DecisionClaim | null>>()
      .mockResolvedValue({ ...claim, assessment: null });
    const tx = {
      claim: { findUnique: transactionFindUnique },
    } as unknown as Prisma.TransactionClient;
    await expect(
      service.findClaimForDecision(claimId, 5, admin, tx),
    ).rejects.toMatchObject({
      status: 409,
      message: 'A completed assessment is required before recording a decision',
    });
    expect(findUnique).not.toHaveBeenCalled();
  });

  it('propagates database failures instead of reporting a missing claim', async () => {
    const failure = new Error('Fictional database failure');
    findUnique.mockRejectedValue(failure);
    await expect(service.findClaimForDecision(claimId, 5, admin)).rejects.toBe(
      failure,
    );
  });

  it('waits for the claim before looking up its purchase', async () => {
    let release!: (value: DecisionClaim) => void;
    findUnique.mockReturnValue(
      new Promise<DecisionClaim>((resolve) => {
        release = resolve;
      }),
    );
    const result = service.findClaimForDecision(claimId, 5, admin);
    expect(findPurchase).not.toHaveBeenCalled();
    release(claim);
    await expect(result).resolves.toEqual(eligibleClaim);
    expect(findPurchase).toHaveBeenCalledTimes(1);
  });

  it('propagates a purchase lookup failure', async () => {
    const failure = new Error('Fictional purchase lookup failure');
    findPurchase.mockRejectedValue(failure);
    await expect(service.findClaimForDecision(claimId, 5, admin)).rejects.toBe(
      failure,
    );
  });

  it('does not look up a purchase for an ineligible claim', async () => {
    findUnique.mockResolvedValue({ ...claim, status: ClaimStatus.SUBMITTED });
    await expect(
      service.findClaimForDecision(claimId, 5, admin),
    ).rejects.toMatchObject({ status: 409 });
    expect(findPurchase).not.toHaveBeenCalled();
  });
});

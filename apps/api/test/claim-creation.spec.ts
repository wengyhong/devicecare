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
import { ClaimsService } from '../src/claims/claims.service.js';
import { OutboxService } from '../src/automation/outbox.service.js';
import { RETURN_WINDOW_DAYS } from '../src/claims/claim-policy.js';
import type { CreateClaimInput } from '../src/claims/create-claim.schema.js';
import type { StaffAccess } from '../src/auth/staff-access.service.js';
import { PrismaService } from '../src/database/prisma.service.js';
import type { Prisma } from '../src/generated/prisma/client.js';
import {
  ClaimHistoryAction,
  ClaimStatus,
  ClaimType,
  StaffRole,
} from '../src/generated/prisma/enums.js';

describe('Claim creation', () => {
  const timestamp = new Date('2026-12-03T04:00:00.000Z');
  const purchase = {
    id: '11111111-1111-4111-8111-111111111111',
    storeId: '22222222-2222-4222-8222-222222222222',
    purchasedOn: new Date('2026-12-01T00:00:00.000Z'),
    warrantyMonths: 12,
  };
  const staff: StaffAccess = {
    staffId: '33333333-3333-4333-8333-333333333333',
    role: StaffRole.STORE_STAFF,
    storeIds: [purchase.storeId],
  };
  const input: CreateClaimInput = {
    purchaseRecordId: purchase.id,
    type: ClaimType.WARRANTY,
    description: 'Fictional device does not power on.',
  };
  const claim = {
    id: '44444444-4444-4444-8444-444444444444',
    ...input,
    submittedById: staff.staffId,
    assignedAssessorId: null,
    status: ClaimStatus.SUBMITTED,
    version: 1,
    resolvedAt: null,
    createdAt: timestamp,
    updatedAt: timestamp,
  };
  const findFirst =
    jest.fn<(query: unknown) => Promise<typeof purchase | null>>();
  const create = jest.fn<(query: unknown) => Promise<typeof claim>>();
  const outsideCreate = jest.fn<(query: unknown) => Promise<typeof claim>>();
  const tx = { claim: { create } } as unknown as Prisma.TransactionClient;
  const transaction =
    jest.fn<
      (
        callback: (tx: Prisma.TransactionClient) => Promise<typeof claim>,
      ) => Promise<typeof claim>
    >();
  const enqueue =
    jest.fn<
      (
        claimId: string,
        storeId: string,
        occurredAt: Date,
        tx: Prisma.TransactionClient,
      ) => Promise<void>
    >();
  let module: TestingModule | undefined;
  let service: ClaimsService;

  beforeEach(async () => {
    jest.useFakeTimers({ now: timestamp });
    findFirst.mockReset().mockResolvedValue(purchase);
    create.mockReset().mockResolvedValue(claim);
    outsideCreate.mockReset();
    transaction.mockReset().mockImplementation((callback) => callback(tx));
    enqueue.mockReset().mockResolvedValue(undefined);
    module = await Test.createTestingModule({
      providers: [
        ClaimsService,
        {
          provide: OutboxService,
          useValue: { enqueueClaimSubmitted: enqueue },
        },
        { provide: RETURN_WINDOW_DAYS, useValue: 14 },
        {
          provide: PrismaService,
          useValue: {
            purchaseRecord: { findFirst },
            claim: { create: outsideCreate },
            $transaction: transaction,
          },
        },
      ],
    }).compile();
    service = module.get(ClaimsService);
  });

  afterEach(async () => {
    try {
      await module?.close();
    } finally {
      jest.useRealTimers();
    }
  });

  it.each([ClaimType.RETURN, ClaimType.WARRANTY])(
    'saves an eligible %s with a nested initial audit entry and server-owned values',
    async (type) => {
      await expect(service.create({ ...input, type }, staff)).resolves.toBe(
        claim,
      );
      expect(findFirst).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: purchase.id, storeId: { in: staff.storeIds } },
        }),
      );
      expect(create).toHaveBeenCalledTimes(1);
      expect(outsideCreate).not.toHaveBeenCalled();
      expect(enqueue).toHaveBeenCalledTimes(1);
      expect(enqueue).toHaveBeenCalledWith(
        claim.id,
        purchase.storeId,
        claim.createdAt,
        tx,
      );
      expect(create).toHaveBeenCalledWith({
        data: {
          purchaseRecordId: purchase.id,
          submittedById: staff.staffId,
          type,
          description: input.description,
          status: ClaimStatus.SUBMITTED,
          version: 1,
          history: {
            create: {
              actorId: staff.staffId,
              claimVersion: 1,
              action: ClaimHistoryAction.CLAIM_SUBMITTED,
              fromStatus: null,
              toStatus: ClaimStatus.SUBMITTED,
              changes: {
                purchaseRecordId: purchase.id,
                type,
                description: input.description,
                policyVersion: 'v1',
                evaluationDate: '2026-12-03',
                purchaseDate: '2026-12-01',
                warrantyMonths: 12,
                returnWindowDays: 14,
              },
            },
          },
        },
      });
    },
  );

  it('lets Admin submit without a store assignment while preserving the purchase ID', async () => {
    await service.create(input, {
      ...staff,
      role: StaffRole.ADMIN,
      storeIds: [],
    });
    expect(findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: purchase.id } }),
    );
    expect(create).toHaveBeenCalledTimes(1);
  });

  it.each([StaffRole.WAREHOUSE_STAFF, StaffRole.SUPPORT_STAFF])(
    'denies %s without querying or writing',
    async (role) => {
      await expect(
        service.create(input, { ...staff, role }),
      ).rejects.toMatchObject({ status: 403 });
      expect(findFirst).not.toHaveBeenCalled();
      expect(create).not.toHaveBeenCalled();
      expect(transaction).not.toHaveBeenCalled();
      expect(enqueue).not.toHaveBeenCalled();
    },
  );

  it('does not write when the purchase is missing or outside the resolved scope', async () => {
    findFirst.mockResolvedValue(null);
    await expect(service.create(input, staff)).rejects.toMatchObject({
      status: 404,
      message: 'Purchase not found',
    });
    expect(create).not.toHaveBeenCalled();
  });

  it.each([ClaimType.RETURN, ClaimType.WARRANTY])(
    'rejects a future purchase for %s without writing',
    async (type) => {
      findFirst.mockResolvedValue({
        ...purchase,
        purchasedOn: new Date('2026-12-04T00:00:00Z'),
      });
      await expect(
        service.create({ ...input, type }, staff),
      ).rejects.toMatchObject({ status: 422 });
      expect(create).not.toHaveBeenCalled();
    },
  );

  it('rejects an expired return while allowing the same purchase under warranty', async () => {
    jest.setSystemTime(new Date('2026-12-16T04:00:00Z'));
    await expect(
      service.create({ ...input, type: ClaimType.RETURN }, staff),
    ).rejects.toMatchObject({ status: 422 });
    expect(create).not.toHaveBeenCalled();
    await expect(service.create(input, staff)).resolves.toBe(claim);
  });

  it('rejects an expired warranty without writing', async () => {
    jest.setSystemTime(new Date('2027-12-02T04:00:00Z'));
    await expect(service.create(input, staff)).rejects.toMatchObject({
      status: 422,
    });
    expect(create).not.toHaveBeenCalled();
  });

  it('uses the injected return window and records it in history', async () => {
    const configured = new ClaimsService(
      module!.get(PrismaService),
      30,
      module!.get(OutboxService),
    );
    jest.setSystemTime(new Date('2026-12-31T04:00:00Z'));
    await expect(
      configured.create({ ...input, type: ClaimType.RETURN }, staff),
    ).resolves.toBe(claim);
    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          history: {
            create: expect.objectContaining({
              changes: expect.objectContaining({ returnWindowDays: 30 }),
            }),
          },
        }),
      }),
    );
  });

  it('uses the Malaysian date rather than the UTC date at expiry', async () => {
    jest.setSystemTime(new Date('2026-12-15T15:59:59.999Z'));
    await service.create({ ...input, type: ClaimType.RETURN }, staff);
    create.mockClear();
    jest.setSystemTime(new Date('2026-12-15T16:00:00.000Z'));
    await expect(
      service.create({ ...input, type: ClaimType.RETURN }, staff),
    ).rejects.toMatchObject({ status: 422 });
    expect(create).not.toHaveBeenCalled();
  });

  it('propagates purchase-read failures without attempting a write', async () => {
    const failure = new Error('Fictional purchase read failure');
    findFirst.mockRejectedValue(failure);
    await expect(service.create(input, staff)).rejects.toBe(failure);
    expect(create).not.toHaveBeenCalled();
  });

  it('propagates nested-write failures without reporting success or retrying', async () => {
    const failure = new Error('Fictional nested write failure');
    create.mockRejectedValue(failure);
    await expect(service.create(input, staff)).rejects.toBe(failure);
    expect(create).toHaveBeenCalledTimes(1);
    expect(enqueue).not.toHaveBeenCalled();
  });

  it('propagates enqueue failure without retrying or reporting claim success', async () => {
    const failure = new Error('Fictional enqueue failure');
    enqueue.mockRejectedValueOnce(failure);
    await expect(service.create(input, staff)).rejects.toBe(failure);
    expect(create).toHaveBeenCalledTimes(1);
    expect(enqueue).toHaveBeenCalledTimes(1);
    expect(outsideCreate).not.toHaveBeenCalled();
  });

  it('does not write when the transaction cannot start', async () => {
    const failure = new Error('Fictional transaction start failure');
    transaction.mockRejectedValueOnce(failure);
    await expect(service.create(input, staff)).rejects.toBe(failure);
    expect(create).not.toHaveBeenCalled();
    expect(enqueue).not.toHaveBeenCalled();
  });

  it('propagates commit failure after the transaction callback completes', async () => {
    const failure = new Error('Fictional transaction commit failure');
    transaction.mockImplementationOnce(async (callback) => {
      await callback(tx);
      throw failure;
    });
    await expect(service.create(input, staff)).rejects.toBe(failure);
    expect(enqueue).toHaveBeenCalledTimes(1);
  });

  it('waits for enqueue completion before returning the claim', async () => {
    let complete!: () => void;
    let entered!: () => void;
    const started = new Promise<void>((resolve) => {
      entered = resolve;
    });
    const gate = new Promise<void>((resolve) => {
      complete = resolve;
    });
    enqueue.mockImplementationOnce(() => {
      entered();
      return gate;
    });
    let settled = false;
    const pending = service.create(input, staff).then((result) => {
      settled = true;
      return result;
    });
    await started;
    expect(settled).toBe(false);
    complete();
    await expect(pending).resolves.toBe(claim);
  });
});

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
import { StaffRole } from '../src/generated/prisma/enums.js';
import type { Prisma } from '../src/generated/prisma/client.js';

describe('Assessor assignment access', () => {
  const assessor = {
    id: '11111111-1111-4111-8111-111111111111',
    displayName: 'Fictional Warehouse Staff',
  };
  const admin: StaffAccess = {
    staffId: '22222222-2222-4222-8222-222222222222',
    role: StaffRole.ADMIN,
    storeIds: [],
  };
  const findFirst =
    jest.fn<(query: unknown) => Promise<typeof assessor | null>>();
  let module: TestingModule | undefined;
  let service: ClaimsService;

  beforeEach(async () => {
    module = undefined;
    findFirst.mockReset().mockResolvedValue(assessor);
    module = await Test.createTestingModule({
      providers: [
        ClaimsService,
        OutboxService,
        { provide: RETURN_WINDOW_DAYS, useValue: 14 },
        { provide: PrismaService, useValue: { staffProfile: { findFirst } } },
      ],
    }).compile();
    service = module.get(ClaimsService);
  });

  afterEach(async () => {
    await module?.close();
  });

  it('returns the selected active warehouse assessor for an admin without store assignments', async () => {
    await expect(
      service.findAssessorForAssignment(assessor.id, admin),
    ).resolves.toEqual(assessor);
    expect(findFirst).toHaveBeenCalledTimes(1);
    expect(findFirst).toHaveBeenCalledWith({
      where: {
        id: assessor.id,
        role: StaffRole.WAREHOUSE_STAFF,
        isActive: true,
      },
      select: { id: true, displayName: true },
    });
  });

  it.each([
    StaffRole.STORE_STAFF,
    StaffRole.WAREHOUSE_STAFF,
    StaffRole.SUPPORT_STAFF,
  ])('denies %s before querying even with store assignments', async (role) => {
    await expect(
      service.findAssessorForAssignment(assessor.id, {
        ...admin,
        role,
        storeIds: ['33333333-3333-4333-8333-333333333333'],
      }),
    ).rejects.toMatchObject({ status: 403 });
    expect(findFirst).not.toHaveBeenCalled();
  });

  it('fails closed for an unexpected caller role', async () => {
    const staff = { ...admin, role: 'UNKNOWN' } as unknown as StaffAccess;
    await expect(
      service.findAssessorForAssignment(assessor.id, staff),
    ).rejects.toMatchObject({ status: 403 });
    expect(findFirst).not.toHaveBeenCalled();
  });

  it('throws 404 when the filtered query finds no eligible assessor', async () => {
    findFirst.mockResolvedValue(null);
    await expect(
      service.findAssessorForAssignment(assessor.id, admin),
    ).rejects.toMatchObject({
      status: 404,
      message: 'Active warehouse assessor not found',
    });
  });

  it('queries the supplied transaction client instead of the default client', async () => {
    const transactionFindFirst = jest
      .fn<(query: unknown) => Promise<typeof assessor | null>>()
      .mockResolvedValue(assessor);
    const transaction = {
      staffProfile: { findFirst: transactionFindFirst },
    } as unknown as Prisma.TransactionClient;
    await expect(
      service.findAssessorForAssignment(assessor.id, admin, transaction),
    ).resolves.toEqual(assessor);
    expect(transactionFindFirst).toHaveBeenCalledTimes(1);
    expect(transactionFindFirst).toHaveBeenCalledWith({
      where: {
        id: assessor.id,
        role: StaffRole.WAREHOUSE_STAFF,
        isActive: true,
      },
      select: { id: true, displayName: true },
    });
    expect(findFirst).not.toHaveBeenCalled();
  });

  it('rejects an ineligible assessor from the transaction result without falling back to the default client', async () => {
    const transactionFindFirst = jest
      .fn<(query: unknown) => Promise<typeof assessor | null>>()
      .mockResolvedValue(null);
    const transaction = {
      staffProfile: { findFirst: transactionFindFirst },
    } as unknown as Prisma.TransactionClient;
    await expect(
      service.findAssessorForAssignment(assessor.id, admin, transaction),
    ).rejects.toMatchObject({
      status: 404,
      message: 'Active warehouse assessor not found',
    });
    expect(findFirst).not.toHaveBeenCalled();
  });

  it('propagates database failures instead of treating them as a missing assessor', async () => {
    const failure = new Error('Fictional database failure');
    findFirst.mockRejectedValue(failure);
    await expect(
      service.findAssessorForAssignment(assessor.id, admin),
    ).rejects.toBe(failure);
  });
});

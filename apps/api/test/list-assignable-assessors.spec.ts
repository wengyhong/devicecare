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

describe('List assignable assessors', () => {
  const assessors = [
    {
      id: '11111111-1111-4111-8111-111111111111',
      displayName: 'Fictional Warehouse Staff',
    },
  ];
  const admin: StaffAccess = {
    staffId: '22222222-2222-4222-8222-222222222222',
    role: StaffRole.ADMIN,
    storeIds: [],
  };
  const findMany = jest.fn<(query: unknown) => Promise<typeof assessors>>();
  let module: TestingModule | undefined;
  let service: ClaimsService;

  beforeEach(async () => {
    module = undefined;
    findMany.mockReset().mockResolvedValue(assessors);
    module = await Test.createTestingModule({
      providers: [
        ClaimsService,
        OutboxService,
        { provide: RETURN_WINDOW_DAYS, useValue: 14 },
        { provide: PrismaService, useValue: { staffProfile: { findMany } } },
      ],
    }).compile();
    service = module.get(ClaimsService);
  });
  afterEach(async () => {
    await module?.close();
  });

  it('allows an admin without store assignments and requests only active warehouse IDs and names in stable order', async () => {
    await expect(service.listAssignableAssessors(admin)).resolves.toEqual(
      assessors,
    );
    expect(findMany).toHaveBeenCalledTimes(1);
    expect(findMany).toHaveBeenCalledWith({
      where: { role: StaffRole.WAREHOUSE_STAFF, isActive: true },
      select: { id: true, displayName: true },
      orderBy: [{ displayName: 'asc' }, { id: 'asc' }],
    });
  });

  it('returns an empty list when no assessors are eligible', async () => {
    findMany.mockResolvedValue([]);
    await expect(service.listAssignableAssessors(admin)).resolves.toEqual([]);
  });

  it.each([
    StaffRole.STORE_STAFF,
    StaffRole.WAREHOUSE_STAFF,
    StaffRole.SUPPORT_STAFF,
    'UNKNOWN',
  ])(
    'denies role %s before querying despite store assignments',
    async (role) => {
      await expect(
        service.listAssignableAssessors({
          ...admin,
          role,
          storeIds: ['33333333-3333-4333-8333-333333333333'],
        } as StaffAccess),
      ).rejects.toMatchObject({ status: 403 });
      expect(findMany).not.toHaveBeenCalled();
    },
  );

  it('propagates database failures instead of reporting no eligible assessors', async () => {
    const failure = new Error('Fictional database failure');
    findMany.mockRejectedValue(failure);
    await expect(service.listAssignableAssessors(admin)).rejects.toBe(failure);
  });
});

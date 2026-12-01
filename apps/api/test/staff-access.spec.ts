import 'reflect-metadata';
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  jest,
} from '@jest/globals';
import { ForbiddenException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { TestingModule } from '@nestjs/testing';
import { StaffAccessService } from '../src/auth/staff-access.service.js';
import { PrismaService } from '../src/database/prisma.service.js';
import { StaffRole } from '../src/generated/prisma/enums.js';

type LookupProfile = {
  id: string;
  role: StaffRole;
  isActive: boolean;
  assignments: { storeId: string }[];
};

describe('StaffAccessService', () => {
  const authUserId = '11111111-1111-4111-8111-111111111111';
  const activeProfile: LookupProfile = {
    id: '22222222-2222-4222-8222-222222222222',
    role: StaffRole.STORE_STAFF,
    isActive: true,
    assignments: [
      { storeId: '33333333-3333-4333-8333-333333333333' },
      { storeId: '44444444-4444-4444-8444-444444444444' },
    ],
  };

  let findUnique = jest.fn<(query: unknown) => Promise<LookupProfile | null>>();
  let module: TestingModule | undefined;
  let service: StaffAccessService;

  beforeEach(async () => {
    module = undefined;
    findUnique = jest.fn<(query: unknown) => Promise<LookupProfile | null>>();
    module = await Test.createTestingModule({
      providers: [
        StaffAccessService,
        {
          provide: PrismaService,
          useValue: { staffProfile: { findUnique } },
        },
      ],
    }).compile();

    service = module.get(StaffAccessService);
  });

  afterEach(async () => {
    await module?.close();
  });

  it('rejects an identity without a staff profile', async () => {
    findUnique.mockResolvedValue(null);
    const resolution = service.resolve(authUserId);

    await expect(resolution).rejects.toThrow(ForbiddenException);
    await expect(resolution).rejects.toMatchObject({
      status: 403,
      message: 'Staff access is not enabled',
    });

    expect(findUnique).toHaveBeenCalledWith(
      expect.objectContaining({ where: { authUserId } }),
    );
  });

  it.each(Object.values(StaffRole))(
    'rejects an inactive %s profile even with store assignments',
    async (role) => {
      findUnique.mockResolvedValue({
        ...activeProfile,
        role,
        isActive: false,
      });

      await expect(service.resolve(authUserId)).rejects.toMatchObject({
        status: 403,
        message: 'Staff access is not enabled',
      });
    },
  );

  it.each(Object.values(StaffRole))(
    'returns server-owned access data for an active %s profile',
    async (role) => {
      findUnique.mockResolvedValue({ ...activeProfile, role });

      await expect(service.resolve(authUserId)).resolves.toEqual({
        staffId: activeProfile.id,
        role,
        storeIds: [
          '33333333-3333-4333-8333-333333333333',
          '44444444-4444-4444-8444-444444444444',
        ],
      });
    },
  );

  it.each(Object.values(StaffRole))(
    'does not invent store assignments for an active %s profile',
    async (role) => {
      findUnique.mockResolvedValue({ ...activeProfile, role, assignments: [] });

      await expect(service.resolve(authUserId)).resolves.toEqual({
        staffId: activeProfile.id,
        role,
        storeIds: [],
      });
    },
  );

  it('reads changed roles and store assignments again and rejects subsequent deactivation', async () => {
    const changedProfile: LookupProfile = {
      ...activeProfile,
      role: StaffRole.SUPPORT_STAFF,
      assignments: [{ storeId: '55555555-5555-4555-8555-555555555555' }],
    };
    findUnique
      .mockResolvedValueOnce(activeProfile)
      .mockResolvedValueOnce(changedProfile)
      .mockResolvedValueOnce({ ...changedProfile, isActive: false });

    await expect(service.resolve(authUserId)).resolves.toEqual({
      staffId: activeProfile.id,
      role: StaffRole.STORE_STAFF,
      storeIds: activeProfile.assignments.map(({ storeId }) => storeId),
    });
    await expect(service.resolve(authUserId)).resolves.toEqual({
      staffId: activeProfile.id,
      role: StaffRole.SUPPORT_STAFF,
      storeIds: ['55555555-5555-4555-8555-555555555555'],
    });
    await expect(service.resolve(authUserId)).rejects.toMatchObject({
      status: 403,
      message: 'Staff access is not enabled',
    });

    expect(findUnique).toHaveBeenCalledTimes(3);
  });

  it('rejects a profile removed after a previous successful lookup', async () => {
    findUnique.mockResolvedValueOnce(activeProfile).mockResolvedValueOnce(null);

    await expect(service.resolve(authUserId)).resolves.toMatchObject({
      staffId: activeProfile.id,
    });
    await expect(service.resolve(authUserId)).rejects.toMatchObject({
      status: 403,
      message: 'Staff access is not enabled',
    });
    expect(findUnique).toHaveBeenCalledTimes(2);
  });

  it('looks up each identity independently without carrying access between users', async () => {
    const otherAuthUserId = '66666666-6666-4666-8666-666666666666';
    const otherProfile: LookupProfile = {
      id: '77777777-7777-4777-8777-777777777777',
      role: StaffRole.WAREHOUSE_STAFF,
      isActive: true,
      assignments: [],
    };
    findUnique
      .mockResolvedValueOnce(activeProfile)
      .mockResolvedValueOnce(otherProfile);

    await expect(service.resolve(authUserId)).resolves.toMatchObject({
      staffId: activeProfile.id,
      role: StaffRole.STORE_STAFF,
    });
    await expect(service.resolve(otherAuthUserId)).resolves.toEqual({
      staffId: otherProfile.id,
      role: StaffRole.WAREHOUSE_STAFF,
      storeIds: [],
    });
    expect(findUnique).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({ where: { authUserId } }),
    );
    expect(findUnique).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({ where: { authUserId: otherAuthUserId } }),
    );
  });

  it('propagates lookup failures instead of returning previously resolved access', async () => {
    const failure = new Error('Simulated database lookup failure');
    findUnique
      .mockResolvedValueOnce(activeProfile)
      .mockRejectedValueOnce(failure);

    await expect(service.resolve(authUserId)).resolves.toMatchObject({
      staffId: activeProfile.id,
    });
    await expect(service.resolve(authUserId)).rejects.toBe(failure);
    expect(findUnique).toHaveBeenCalledTimes(2);
  });
});

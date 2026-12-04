import 'reflect-metadata';
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  jest,
} from '@jest/globals';
import {
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { TestingModule } from '@nestjs/testing';
import type { StaffAccess } from '../src/auth/staff-access.service.js';
import { PrismaService } from '../src/database/prisma.service.js';
import { DevicesService } from '../src/devices/devices.service.js';
import type { RegisterDeviceInput } from '../src/devices/register-device.schema.js';
import { StaffRole } from '../src/generated/prisma/enums.js';
import { Prisma } from '../src/generated/prisma/client.js';

describe('DevicesService registration', () => {
  const storeId = '11111111-1111-4111-8111-111111111111';
  const otherStoreId = '22222222-2222-4222-8222-222222222222';
  const staffId = '33333333-3333-4333-8333-333333333333';
  const input: RegisterDeviceInput = {
    storeId,
    serialNumber: 'DEMO-123',
    brand: 'Fictional Devices',
    modelName: 'Demo Phone',
    purchasedOn: '2026-12-02',
    warrantyMonths: 12,
  };
  const staff: StaffAccess = {
    staffId,
    role: StaffRole.STORE_STAFF,
    storeIds: [storeId],
  };
  const timestamp = new Date('2026-12-02T12:00:00.000Z');
  const deviceId = '44444444-4444-4444-8444-444444444444';
  const registered = {
    id: deviceId,
    serialNumber: input.serialNumber,
    brand: input.brand,
    modelName: input.modelName,
    createdAt: timestamp,
    updatedAt: timestamp,
    purchase: {
      id: '55555555-5555-4555-8555-555555555555',
      deviceId,
      storeId,
      purchasedOn: new Date('2026-12-02T00:00:00.000Z'),
      warrantyMonths: 12,
      createdAt: timestamp,
      updatedAt: timestamp,
    },
  };
  const findUnique =
    jest.fn<(query: unknown) => Promise<{ id: string } | null>>();
  const create = jest.fn<(query: unknown) => Promise<typeof registered>>();
  const findFirst =
    jest.fn<(query: unknown) => Promise<typeof registered | null>>();
  const stores = [
    { id: storeId, code: 'T-A', name: 'Fictional Store A' },
    { id: otherStoreId, code: 'T-B', name: 'Fictional Store B' },
  ];
  const findMany =
    jest.fn<
      (query: unknown) => Promise<{ id: string; code: string; name: string }[]>
    >();
  let module: TestingModule | undefined;
  let service: DevicesService;

  beforeEach(async () => {
    module = undefined;
    findUnique.mockReset().mockResolvedValue({ id: storeId });
    create.mockReset().mockResolvedValue(registered);
    findFirst.mockReset().mockResolvedValue(registered);
    findMany.mockReset().mockResolvedValue(stores);
    module = await Test.createTestingModule({
      providers: [
        DevicesService,
        {
          provide: PrismaService,
          useValue: {
            store: { findUnique, findMany },
            device: { create, findFirst },
          },
        },
      ],
    }).compile();
    service = module.get(DevicesService);
  });

  afterEach(async () => {
    await module?.close();
  });

  describe('Device lookup', () => {
    const lookupInput = { serialNumber: 'DEMO-123' };

    it('returns the device and purchase using the serial and all assigned stores', async () => {
      await expect(
        service.lookup(lookupInput, {
          ...staff,
          storeIds: [storeId, otherStoreId],
        }),
      ).resolves.toBe(registered);
      expect(findFirst).toHaveBeenCalledTimes(1);
      expect(findFirst).toHaveBeenCalledWith({
        where: {
          serialNumber: lookupInput.serialNumber,
          purchase: { is: { storeId: { in: [storeId, otherStoreId] } } },
        },
        include: { purchase: true },
      });
      expect(create).not.toHaveBeenCalled();
      expect(findUnique).not.toHaveBeenCalled();
      expect(findMany).not.toHaveBeenCalled();
    });

    it.each([{ storeIds: [] }, { storeIds: [otherStoreId] }])(
      'allows Admin to search all stores regardless of assignments $storeIds',
      async ({ storeIds }) => {
        await expect(
          service.lookup(lookupInput, {
            ...staff,
            role: StaffRole.ADMIN,
            storeIds,
          }),
        ).resolves.toBe(registered);
        expect(findFirst).toHaveBeenCalledWith({
          where: {
            serialNumber: lookupInput.serialNumber,
            purchase: { isNot: null },
          },
          include: { purchase: true },
        });
      },
    );

    it.each([StaffRole.WAREHOUSE_STAFF, StaffRole.SUPPORT_STAFF])(
      'denies %s before any database access despite matching assignments',
      async (role) => {
        await expect(
          service.lookup(lookupInput, { ...staff, role }),
        ).rejects.toBeInstanceOf(ForbiddenException);
        expect(findFirst).not.toHaveBeenCalled();
        expect(findUnique).not.toHaveBeenCalled();
        expect(findMany).not.toHaveBeenCalled();
        expect(create).not.toHaveBeenCalled();
      },
    );

    it('keeps an empty store scope restricted and returns 404', async () => {
      findFirst.mockResolvedValue(null);
      await expect(
        service.lookup(lookupInput, { ...staff, storeIds: [] }),
      ).rejects.toMatchObject({ status: 404, message: 'Device not found' });
      expect(findFirst).toHaveBeenCalledWith({
        where: {
          serialNumber: lookupInput.serialNumber,
          purchase: { is: { storeId: { in: [] } } },
        },
        include: { purchase: true },
      });
    });

    it.each([StaffRole.STORE_STAFF, StaffRole.ADMIN])(
      'returns the same generic 404 for a null query result for %s',
      async (role) => {
        findFirst.mockResolvedValue(null);
        const lookup = service.lookup(lookupInput, { ...staff, role });
        await expect(lookup).rejects.toBeInstanceOf(NotFoundException);
        await expect(lookup).rejects.toMatchObject({
          status: 404,
          response: {
            statusCode: 404,
            error: 'Not Found',
            message: 'Device not found',
          },
        });
      },
    );

    it('uses the current assignments on each lookup', async () => {
      await service.lookup(lookupInput, staff);
      await service.lookup(lookupInput, { ...staff, storeIds: [otherStoreId] });
      expect(findFirst).toHaveBeenNthCalledWith(
        1,
        expect.objectContaining({
          where: {
            serialNumber: lookupInput.serialNumber,
            purchase: { is: { storeId: { in: [storeId] } } },
          },
        }),
      );
      expect(findFirst).toHaveBeenNthCalledWith(
        2,
        expect.objectContaining({
          where: {
            serialNumber: lookupInput.serialNumber,
            purchase: { is: { storeId: { in: [otherStoreId] } } },
          },
        }),
      );
    });

    it('propagates database failures instead of returning 404', async () => {
      const failure = new Error('Fictional device lookup database failure');
      findFirst.mockRejectedValue(failure);
      await expect(service.lookup(lookupInput, staff)).rejects.toBe(failure);
    });
  });

  describe('Registration store lookup', () => {
    it('allows Admin to query all stores without requiring assignments', async () => {
      await expect(
        service.listRegistrationStores({
          staffId,
          role: StaffRole.ADMIN,
          storeIds: [],
        }),
      ).resolves.toEqual(stores);
      expect(findMany).toHaveBeenCalledWith({
        where: {},
        select: { id: true, code: true, name: true },
        orderBy: { code: 'asc' },
      });
    });

    it('scopes store staff to all of their assigned store IDs in the query', async () => {
      await expect(
        service.listRegistrationStores({
          ...staff,
          storeIds: [storeId, otherStoreId],
        }),
      ).resolves.toEqual(stores);
      expect(findMany).toHaveBeenCalledWith({
        where: { id: { in: [storeId, otherStoreId] } },
        select: { id: true, code: true, name: true },
        orderBy: { code: 'asc' },
      });
    });

    it('uses an empty filter list for store staff with no assignments', async () => {
      findMany.mockResolvedValue([]);
      await expect(
        service.listRegistrationStores({ ...staff, storeIds: [] }),
      ).resolves.toEqual([]);
      expect(findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: { in: [] } },
        }),
      );
    });

    it.each([StaffRole.WAREHOUSE_STAFF, StaffRole.SUPPORT_STAFF])(
      'denies %s before querying stores despite a matching assignment',
      async (role) => {
        await expect(
          service.listRegistrationStores({ ...staff, role }),
        ).rejects.toBeInstanceOf(ForbiddenException);
        expect(findMany).not.toHaveBeenCalled();
        expect(findUnique).not.toHaveBeenCalled();
        expect(create).not.toHaveBeenCalled();
      },
    );

    it('propagates lookup failures instead of returning an empty success', async () => {
      const failure = new Error('Fictional store lookup failure');
      findMany.mockRejectedValue(failure);
      await expect(service.listRegistrationStores(staff)).rejects.toBe(failure);
    });

    it('uses current assignments on each call rather than reusing a previous scope', async () => {
      findMany
        .mockResolvedValueOnce([stores[0]])
        .mockResolvedValueOnce([stores[1]]);
      await expect(service.listRegistrationStores(staff)).resolves.toEqual([
        stores[0],
      ]);
      await expect(
        service.listRegistrationStores({ ...staff, storeIds: [otherStoreId] }),
      ).resolves.toEqual([stores[1]]);
      expect(findMany).toHaveBeenNthCalledWith(
        1,
        expect.objectContaining({
          where: { id: { in: [storeId] } },
        }),
      );
      expect(findMany).toHaveBeenNthCalledWith(
        2,
        expect.objectContaining({
          where: { id: { in: [otherStoreId] } },
        }),
      );
    });
  });

  it('returns the registered device with its purchase for assigned store staff', async () => {
    await expect(service.register(input, staff)).resolves.toBe(registered);
    expect(findUnique).toHaveBeenCalledWith({
      where: { id: storeId },
      select: { id: true },
    });
    expect(create).toHaveBeenCalledTimes(1);
  });

  it('allows Admin to register without a store assignment', async () => {
    await expect(
      service.register(input, {
        staffId,
        role: StaffRole.ADMIN,
        storeIds: [],
      }),
    ).resolves.toBe(registered);
    expect(create).toHaveBeenCalledTimes(1);
  });

  it.each([
    {
      name: 'another store',
      role: StaffRole.STORE_STAFF,
      storeIds: [otherStoreId],
    },
    { name: 'no assigned stores', role: StaffRole.STORE_STAFF, storeIds: [] },
    {
      name: 'warehouse role',
      role: StaffRole.WAREHOUSE_STAFF,
      storeIds: [storeId],
    },
    {
      name: 'support role',
      role: StaffRole.SUPPORT_STAFF,
      storeIds: [storeId],
    },
  ])('denies $name before any database access', async ({ role, storeIds }) => {
    await expect(
      service.register(input, { staffId, role, storeIds }),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(findUnique).not.toHaveBeenCalled();
    expect(create).not.toHaveBeenCalled();
  });

  it('returns 404 for a missing authorised store without attempting creation', async () => {
    findUnique.mockResolvedValue(null);
    const registration = service.register(input, staff);
    await expect(registration).rejects.toBeInstanceOf(NotFoundException);
    await expect(registration).rejects.toMatchObject({
      status: 404,
      message: 'Store not found',
    });
    expect(create).not.toHaveBeenCalled();
  });

  it('propagates store lookup failures without misreporting a missing store', async () => {
    const failure = new Error('Fictional database connection failure');
    findUnique.mockRejectedValue(failure);
    await expect(service.register(input, staff)).rejects.toBe(failure);
    expect(create).not.toHaveBeenCalled();
  });

  it('translates a Prisma uniqueness violation into a generic 409 conflict', async () => {
    const failure = new Prisma.PrismaClientKnownRequestError(
      'Fictional private database duplicate details',
      {
        code: 'P2002',
        clientVersion: Prisma.prismaVersion.client,
        meta: { target: ['serialNumber'] },
      },
    );
    create.mockRejectedValue(failure);
    const registration = service.register(input, staff);

    await expect(registration).rejects.toBeInstanceOf(ConflictException);
    await expect(registration).rejects.toMatchObject({
      status: 409,
      response: {
        statusCode: 409,
        error: 'Conflict',
        message: 'Device registration conflicts with an existing record',
      },
    });
    expect(create).toHaveBeenCalledTimes(1);
  });

  it('preserves other Prisma errors instead of treating them as uniqueness conflicts', async () => {
    const failure = new Prisma.PrismaClientKnownRequestError(
      'Fictional foreign key failure',
      { code: 'P2003', clientVersion: Prisma.prismaVersion.client },
    );
    create.mockRejectedValue(failure);

    await expect(service.register(input, staff)).rejects.toBe(failure);
  });

  it('does not translate an unrelated error merely because it has a P2002 code', async () => {
    const failure = Object.assign(new Error('Fictional unrelated failure'), {
      code: 'P2002',
    });
    create.mockRejectedValue(failure);

    await expect(service.register(input, staff)).rejects.toBe(failure);
  });

  it('propagates unexpected write failures instead of reporting success', async () => {
    const failure = new Error('Fictional database write failure');
    create.mockRejectedValue(failure);
    await expect(service.register(input, staff)).rejects.toBe(failure);
    expect(findUnique).toHaveBeenCalledTimes(1);
    expect(create).toHaveBeenCalledTimes(1);
  });
});

import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
} from '@jest/globals';
import {
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import type { StaffAccess } from '../src/auth/staff-access.service.js';
import { PrismaService } from '../src/database/prisma.service.js';
import { DevicesService } from '../src/devices/devices.service.js';
import { registerDeviceSchema } from '../src/devices/register-device.schema.js';
import type { RegisterDeviceInput } from '../src/devices/register-device.schema.js';
import { lookupDeviceSchema } from '../src/devices/lookup-device.schema.js';
import { StaffRole } from '../src/generated/prisma/enums.js';
import { loadTestDatabaseUrl } from './helpers/test-database.js';

describe('Device registration with PostgreSQL', () => {
  let prisma: PrismaService;
  let service: DevicesService;
  let storeIds: string[] = [];
  let stores: { id: string; code: string; name: string }[] = [];
  let input: RegisterDeviceInput;
  let staff: StaffAccess;

  beforeAll(async () => {
    prisma = new PrismaService(loadTestDatabaseUrl());
    await prisma.$connect();
    service = new DevicesService(prisma);
  });

  beforeEach(async () => {
    storeIds = [randomUUID(), randomUUID()];
    input = registerDeviceSchema.parse({
      storeId: storeIds[0],
      serialNumber: ` reg-${randomUUID()} `,
      brand: ' Fictional Devices ',
      modelName: ' Registration Demo ',
      purchasedOn: '2024-02-29',
      warrantyMonths: 24,
    });
    // Authentication is tested separately; this service receives resolved access.
    staff = {
      staffId: randomUUID(),
      role: StaffRole.STORE_STAFF,
      storeIds: [storeIds[0]],
    };
    stores = storeIds.map((id, index) => ({
      id,
      code: `T-${index === 0 ? 'Z' : 'A'}-${randomUUID().slice(0, 8)}`,
      name: 'Fictional Registration Store',
    }));
    await prisma.store.createMany({ data: stores });
  });

  afterEach(async () => {
    if (!prisma) return;
    await prisma.purchaseRecord.deleteMany({
      where: { storeId: { in: storeIds } },
    });
    await prisma.device.deleteMany({
      where: { serialNumber: input.serialNumber },
    });
    await prisma.store.deleteMany({ where: { id: { in: storeIds } } });
  });

  afterAll(async () => {
    await prisma?.$disconnect();
  });

  async function expectNoRegistration() {
    expect(
      await prisma.device.count({
        where: { serialNumber: input.serialNumber },
      }),
    ).toBe(0);
    expect(
      await prisma.purchaseRecord.count({
        where: { storeId: { in: storeIds } },
      }),
    ).toBe(0);
  }

  describe('Device lookup', () => {
    it('finds a device and its purchase in an assigned store using normalized serial input', async () => {
      const registered = await service.register(input, staff);
      const lookupInput = lookupDeviceSchema.parse({
        serialNumber: ` ${input.serialNumber.toLowerCase()} `,
      });

      const result = await service.lookup(lookupInput, staff);
      expect(result).toEqual(registered);
      expect(result.purchase?.storeId).toBe(storeIds[0]);
      expect(result.purchase?.purchasedOn.toISOString()).toBe(
        '2024-02-29T00:00:00.000Z',
      );
    });

    it('returns the same 404 for another store device and a nonexistent serial', async () => {
      const registered = await service.register(input, staff);
      const otherStaff = { ...staff, storeIds: [storeIds[1]] };
      for (const serialNumber of [
        input.serialNumber,
        `MISSING-${randomUUID()}`,
      ]) {
        const lookup = service.lookup({ serialNumber }, otherStaff);
        await expect(lookup).rejects.toBeInstanceOf(NotFoundException);
        await expect(lookup).rejects.toMatchObject({
          status: 404,
          response: {
            statusCode: 404,
            error: 'Not Found',
            message: 'Device not found',
          },
        });
      }
      expect(
        await prisma.device.findUnique({
          where: { id: registered.id },
          include: { purchase: true },
        }),
      ).toEqual(registered);
    });

    it("allows a purchase in any of the caller's assigned stores", async () => {
      const registered = await service.register(input, staff);
      await expect(
        service.lookup(input, {
          ...staff,
          storeIds: [storeIds[1], storeIds[0]],
        }),
      ).resolves.toEqual(registered);
    });

    it('returns 404 for store staff with no assignments even when the serial exists', async () => {
      await service.register(input, staff);
      await expect(
        service.lookup(input, { ...staff, storeIds: [] }),
      ).rejects.toMatchObject({ status: 404, message: 'Device not found' });
    });

    it.each(['none', 'another store'])(
      'lets Admin find a purchase with %s assigned',
      async (assignment) => {
        const registered = await service.register(input, staff);
        await expect(
          service.lookup(input, {
            ...staff,
            role: StaffRole.ADMIN,
            storeIds: assignment === 'none' ? [] : [storeIds[1]],
          }),
        ).resolves.toEqual(registered);
      },
    );

    it.each([StaffRole.STORE_STAFF, StaffRole.ADMIN])(
      'returns 404 for a device without a purchase for %s',
      async (role) => {
        const { serialNumber, brand, modelName } = input;
        const orphan = await prisma.device.create({
          data: { serialNumber, brand, modelName },
        });
        await expect(
          service.lookup(input, { ...staff, role }),
        ).rejects.toMatchObject({ status: 404, message: 'Device not found' });
        expect(
          await prisma.device.findUnique({ where: { id: orphan.id } }),
        ).toEqual(orphan);
      },
    );

    it('returns 404 for an absent serial even for Admin', async () => {
      await expect(
        service.lookup(input, {
          ...staff,
          role: StaffRole.ADMIN,
          storeIds: [],
        }),
      ).rejects.toMatchObject({ status: 404, message: 'Device not found' });
      await expectNoRegistration();
    });

    it.each([StaffRole.WAREHOUSE_STAFF, StaffRole.SUPPORT_STAFF])(
      'denies %s even when the device belongs to an assigned store',
      async (role) => {
        await service.register(input, staff);
        await expect(
          service.lookup(input, { ...staff, role }),
        ).rejects.toBeInstanceOf(ForbiddenException);
      },
    );

    it('honours a changed resolved store scope without changing the purchase', async () => {
      const registered = await service.register(input, staff);
      await expect(service.lookup(input, staff)).resolves.toEqual(registered);
      await expect(
        service.lookup(input, { ...staff, storeIds: [storeIds[1]] }),
      ).rejects.toMatchObject({ status: 404, message: 'Device not found' });
      await expect(service.lookup(input, staff)).resolves.toEqual(registered);
    });
  });

  describe('Registration store lookup', () => {
    it('returns only the assigned store and the public selection fields', async () => {
      expect(await service.listRegistrationStores(staff)).toEqual([stores[0]]);
    });

    it('returns multiple assigned stores sorted by code rather than assignment order', async () => {
      expect(
        await service.listRegistrationStores({ ...staff, storeIds }),
      ).toEqual([stores[1], stores[0]]);
    });

    it('returns no stores when store staff have no assignments', async () => {
      expect(
        await service.listRegistrationStores({ ...staff, storeIds: [] }),
      ).toEqual([]);
    });

    it('allows Admin to see stores without assignments and returns only selection fields', async () => {
      const result = await service.listRegistrationStores({
        ...staff,
        role: StaffRole.ADMIN,
        storeIds: [],
      });
      // Other suites may leave unrelated fixtures; make assertions on our own rows.
      expect(result.filter((store) => storeIds.includes(store.id))).toEqual([
        stores[1],
        stores[0],
      ]);
      for (const store of result) {
        expect(Object.keys(store).sort()).toEqual(['code', 'id', 'name']);
      }
    });

    it.each([StaffRole.WAREHOUSE_STAFF, StaffRole.SUPPORT_STAFF])(
      'denies %s even when its assigned store exists',
      async (role) => {
        await expect(
          service.listRegistrationStores({ ...staff, role }),
        ).rejects.toBeInstanceOf(ForbiddenException);
      },
    );
  });

  it('persists the validated device and linked purchase and returns both', async () => {
    const registered = await service.register(input, staff);
    expect(registered).toMatchObject({
      serialNumber: input.serialNumber,
      brand: 'Fictional Devices',
      modelName: 'Registration Demo',
      purchase: {
        deviceId: registered.id,
        storeId: input.storeId,
        purchasedOn: new Date('2024-02-29T00:00:00.000Z'),
        warrantyMonths: 24,
      },
    });
    expect(registered.purchase?.purchasedOn.toISOString()).toBe(
      '2024-02-29T00:00:00.000Z',
    );
    expect(
      await prisma.device.findUnique({
        where: { id: registered.id },
        include: { purchase: true },
      }),
    ).toEqual(registered);
    expect(
      await prisma.purchaseRecord.count({ where: { deviceId: registered.id } }),
    ).toBe(1);
  });

  it('lets Admin register in a store outside its assignment list', async () => {
    const registered = await service.register(input, {
      ...staff,
      role: StaffRole.ADMIN,
      storeIds: [],
    });
    expect(registered.purchase?.storeId).toBe(input.storeId);
    expect(
      await prisma.device.count({
        where: { serialNumber: input.serialNumber },
      }),
    ).toBe(1);
  });

  it('denies cross-store registration without persisting either record', async () => {
    await expect(
      service.register({ ...input, storeId: storeIds[1] }, staff),
    ).rejects.toBeInstanceOf(ForbiddenException);
    await expectNoRegistration();
  });

  it('returns 404 for a nonexistent store without persisting either record', async () => {
    await expect(
      service.register(
        { ...input, storeId: randomUUID() },
        {
          ...staff,
          role: StaffRole.ADMIN,
          storeIds: [],
        },
      ),
    ).rejects.toBeInstanceOf(NotFoundException);
    await expectNoRegistration();
  });

  it('rejects an equivalent normalized serial without duplicating or changing the original purchase', async () => {
    const first = await service.register(input, staff);
    const duplicate = registerDeviceSchema.parse({
      ...input,
      serialNumber: ` ${input.serialNumber.toLowerCase()} `,
    });
    const registration = service.register(duplicate, staff);
    await expect(registration).rejects.toBeInstanceOf(ConflictException);
    await expect(registration).rejects.toMatchObject({
      status: 409,
      message: 'Device registration conflicts with an existing record',
    });
    expect(
      await prisma.device.count({
        where: { serialNumber: input.serialNumber },
      }),
    ).toBe(1);
    expect(
      await prisma.purchaseRecord.count({
        where: { storeId: { in: storeIds } },
      }),
    ).toBe(1);
    expect(
      await prisma.device.findUnique({
        where: { id: first.id },
        include: { purchase: true },
      }),
    ).toEqual(first);
  });

  it('rolls back the device when the nested purchase fails and permits a valid retry', async () => {
    // Deliberately bypass request validation to force a real purchase CHECK failure.
    await expect(
      service.register({ ...input, warrantyMonths: 0 }, staff),
    ).rejects.toThrow();
    await expectNoRegistration();

    const registered = await service.register(input, staff);
    expect(registered.purchase?.warrantyMonths).toBe(24);
    expect(
      await prisma.device.count({
        where: { serialNumber: input.serialNumber },
      }),
    ).toBe(1);
  });

  it('allows only one concurrent registration of the same serial without an orphan purchase', async () => {
    const results = await Promise.allSettled([
      service.register(input, staff),
      service.register(input, staff),
    ]);
    expect(
      results.filter((result) => result.status === 'fulfilled'),
    ).toHaveLength(1);
    expect(
      results.filter((result) => result.status === 'rejected'),
    ).toHaveLength(1);
    const rejected = results.find((result) => result.status === 'rejected');
    expect(rejected?.reason).toBeInstanceOf(ConflictException);
    expect(rejected?.reason).toMatchObject({
      status: 409,
      message: 'Device registration conflicts with an existing record',
    });
    expect(
      await prisma.device.count({
        where: { serialNumber: input.serialNumber },
      }),
    ).toBe(1);
    expect(
      await prisma.purchaseRecord.count({
        where: { storeId: { in: storeIds } },
      }),
    ).toBe(1);
  });
});

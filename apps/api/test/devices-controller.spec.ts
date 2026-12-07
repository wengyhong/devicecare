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
  InternalServerErrorException,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { TestingModule } from '@nestjs/testing';
import type { StaffAccess } from '../src/auth/staff-access.service.js';
import { StaffAuthGuard } from '../src/auth/staff-auth.guard.js';
import type { StaffRequest } from '../src/auth/staff-request.js';
import { DevicesController } from '../src/devices/devices.controller.js';
import { DevicesService } from '../src/devices/devices.service.js';
import type { RegisterDeviceInput } from '../src/devices/register-device.schema.js';
import { StaffRole } from '../src/generated/prisma/enums.js';

type RegisteredDevice = Awaited<ReturnType<DevicesService['register']>>;

describe('DevicesController', () => {
  const storeId = '11111111-1111-4111-8111-111111111111';
  const deviceId = '22222222-2222-4222-8222-222222222222';
  const purchaseId = '33333333-3333-4333-8333-333333333333';
  const input: RegisterDeviceInput = {
    storeId,
    serialNumber: 'DEMO-123',
    brand: 'Fictional Devices',
    modelName: 'Demo Phone',
    purchasedOn: '2026-12-02',
    warrantyMonths: 12,
  };
  const staff: StaffAccess = {
    staffId: '44444444-4444-4444-8444-444444444444',
    role: StaffRole.STORE_STAFF,
    storeIds: [storeId],
  };
  const timestamp = new Date('2026-12-02T12:00:00.000Z');
  const device: RegisteredDevice = {
    id: deviceId,
    serialNumber: input.serialNumber,
    brand: input.brand,
    modelName: input.modelName,
    createdAt: timestamp,
    updatedAt: timestamp,
    purchase: {
      id: purchaseId,
      deviceId,
      storeId,
      purchasedOn: new Date('2026-12-02T00:00:00.000Z'),
      warrantyMonths: 12,
      createdAt: timestamp,
      updatedAt: timestamp,
    },
  };
  const register =
    jest.fn<
      (
        input: RegisterDeviceInput,
        staff: StaffAccess,
      ) => Promise<RegisteredDevice>
    >();
  const stores = [{ id: storeId, code: 'KL001', name: 'Fictional Demo Store' }];
  const listRegistrationStores =
    jest.fn<(staff: StaffAccess) => Promise<typeof stores>>();
  const lookup = jest.fn<DevicesService['lookup']>();
  let module: TestingModule | undefined;
  let controller: DevicesController;
  let request: StaffRequest;

  beforeEach(async () => {
    module = undefined;
    register.mockReset().mockResolvedValue(device);
    listRegistrationStores.mockReset().mockResolvedValue(stores);
    lookup.mockReset().mockResolvedValue(device);
    request = { staff } as StaffRequest;
    module = await Test.createTestingModule({
      controllers: [DevicesController],
      providers: [
        {
          provide: DevicesService,
          useValue: { register, listRegistrationStores, lookup },
        },
      ],
    })
      .overrideGuard(StaffAuthGuard)
      .useValue({ canActivate: () => true })
      .compile();
    controller = module.get(DevicesController);
  });

  afterEach(async () => {
    await module?.close();
  });

  it('rejects missing staff access before invoking device lookup', async () => {
    await expect(
      controller.lookupDevice({ serialNumber: 'DEMO-123' }, {} as StaffRequest),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    expect(lookup).not.toHaveBeenCalled();
  });

  describe('Registration store lookup', () => {
    it.each([
      { name: 'assigned stores', result: stores },
      { name: 'an empty store list', result: [] },
    ])(
      'returns $name using the staff access attached to the request',
      async ({ result }) => {
        listRegistrationStores.mockResolvedValue(result);
        await expect(controller.listRegistrationStores(request)).resolves.toBe(
          result,
        );
        expect(listRegistrationStores).toHaveBeenCalledTimes(1);
        expect(listRegistrationStores).toHaveBeenCalledWith(staff);
        expect(register).not.toHaveBeenCalled();
      },
    );

    it('rejects missing staff access without calling the lookup service', async () => {
      await expect(
        controller.listRegistrationStores({} as StaffRequest),
      ).rejects.toBeInstanceOf(UnauthorizedException);
      expect(listRegistrationStores).not.toHaveBeenCalled();
    });

    it.each([
      new ForbiddenException('Fictional lookup permission denial'),
      new Error('Fictional lookup database failure'),
    ])('preserves service lookup errors: %s', async (failure) => {
      listRegistrationStores.mockRejectedValue(failure);
      await expect(controller.listRegistrationStores(request)).rejects.toBe(
        failure,
      );
    });
  });

  it('returns the explicit response contract with a date-only purchase value', async () => {
    await expect(controller.register(input, request)).resolves.toEqual({
      id: deviceId,
      serialNumber: 'DEMO-123',
      brand: 'Fictional Devices',
      modelName: 'Demo Phone',
      purchase: {
        id: purchaseId,
        storeId,
        purchasedOn: '2026-12-02',
        warrantyMonths: 12,
      },
    });
    expect(register).toHaveBeenCalledTimes(1);
    expect(register).toHaveBeenCalledWith(input, staff);
  });

  it.each(['2024-02-29', '2026-12-31', '2027-01-01'])(
    'preserves purchase calendar date %s in the response',
    async (purchasedOn) => {
      register.mockResolvedValue({
        ...device,
        purchase: {
          ...device.purchase!,
          purchasedOn: new Date(`${purchasedOn}T00:00:00.000Z`),
        },
      });
      const response = await controller.register(
        { ...input, purchasedOn },
        request,
      );

      expect(response.purchase.purchasedOn).toBe(purchasedOn);
    },
  );

  it('rejects missing staff access before invoking the service', async () => {
    const missingStaffRequest = {} as StaffRequest;
    const response = controller.register(input, missingStaffRequest);

    await expect(response).rejects.toBeInstanceOf(UnauthorizedException);
    await expect(response).rejects.toMatchObject({ status: 401 });
    expect(register).not.toHaveBeenCalled();
  });

  it('rejects an unexpected missing purchase instead of returning incomplete success', async () => {
    register.mockResolvedValue({ ...device, purchase: null });
    const response = controller.register(input, request);

    await expect(response).rejects.toBeInstanceOf(InternalServerErrorException);
    await expect(response).rejects.toMatchObject({
      status: 500,
      message: 'Device registration returned no purchase',
    });
  });

  it.each([
    new ForbiddenException('Fictional permission denial'),
    new NotFoundException('Store not found'),
    new ConflictException(
      'Device registration conflicts with an existing record',
    ),
    new Error('Fictional database failure'),
  ])('preserves service errors: %s', async (failure) => {
    register.mockRejectedValue(failure);

    await expect(controller.register(input, request)).rejects.toBe(failure);
    expect(register).toHaveBeenCalledTimes(1);
  });
});

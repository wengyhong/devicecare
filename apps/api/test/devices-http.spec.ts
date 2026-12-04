import 'reflect-metadata';
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  jest,
} from '@jest/globals';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { errors } from 'jose';
import request from 'supertest';
import { AppModule } from '../src/app.module.js';
import type { SupabaseTokenClaims } from '../src/auth/supabase-token.schema.js';
import { SupabaseTokenService } from '../src/auth/supabase-token.service.js';
import { PrismaService } from '../src/database/prisma.service.js';
import type { DevicesService } from '../src/devices/devices.service.js';
import { Prisma } from '../src/generated/prisma/client.js';
import { StaffRole } from '../src/generated/prisma/enums.js';

type Profile = {
  id: string;
  role: StaffRole;
  isActive: boolean;
  assignments: { storeId: string }[];
};
type RegistrationWrite = {
  data: {
    serialNumber: string;
    brand: string;
    modelName: string;
    purchase: {
      create: { storeId: string; purchasedOn: Date; warrantyMonths: number };
    };
  };
  include: { purchase: true };
};
type RegisteredDevice = Awaited<ReturnType<DevicesService['register']>>;

describe('Device registration HTTP endpoint', () => {
  const authUserId = '11111111-1111-4111-8111-111111111111';
  const staffId = '22222222-2222-4222-8222-222222222222';
  const storeId = '33333333-3333-4333-8333-333333333333';
  const otherStoreId = '44444444-4444-4444-8444-444444444444';
  const deviceId = '55555555-5555-4555-8555-555555555555';
  const purchaseId = '66666666-6666-4666-8666-666666666666';
  const now = Math.floor(Date.now() / 1000);
  const claims: SupabaseTokenClaims = {
    sub: authUserId,
    session_id: '77777777-7777-4777-8777-777777777777',
    role: 'authenticated',
    is_anonymous: false,
    iat: now,
    exp: now + 300,
  };
  const profile: Profile = {
    id: staffId,
    role: StaffRole.STORE_STAFF,
    isActive: true,
    assignments: [{ storeId }],
  };
  const input = {
    storeId,
    serialNumber: ' demo-123 ',
    brand: ' Fictional Devices ',
    modelName: ' Demo Phone ',
    purchasedOn: '2026-12-02',
    warrantyMonths: 12,
  };
  const verify = jest.fn<(token: string) => Promise<SupabaseTokenClaims>>();
  const findStaff = jest.fn<(query: unknown) => Promise<Profile | null>>();
  const findStore =
    jest.fn<(query: unknown) => Promise<{ id: string } | null>>();
  const create =
    jest.fn<(write: RegistrationWrite) => Promise<RegisteredDevice>>();
  const findDevice =
    jest.fn<(query: unknown) => Promise<RegisteredDevice | null>>();
  const timestamp = new Date('2026-12-02T12:00:00.000Z');
  const lookupDevice: RegisteredDevice = {
    id: deviceId,
    serialNumber: 'DEMO-123',
    brand: 'Fictional Devices',
    modelName: 'Demo Phone',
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
  const stores = [
    { id: storeId, code: 'KL001', name: 'Fictional Central Store' },
    { id: otherStoreId, code: 'PG001', name: 'Fictional North Store' },
  ];
  const findStores = jest.fn<(query: unknown) => Promise<typeof stores>>();
  let app: INestApplication | undefined;

  beforeEach(async () => {
    app = undefined;
    verify.mockReset().mockResolvedValue(claims);
    findStaff.mockReset().mockResolvedValue(profile);
    findStore.mockReset().mockResolvedValue({ id: storeId });
    findStores.mockReset().mockResolvedValue([stores[0]]);
    findDevice.mockReset().mockResolvedValue(lookupDevice);
    create.mockReset().mockImplementation(async ({ data }) => {
      const timestamp = new Date('2026-12-02T12:00:00.000Z');
      return {
        id: deviceId,
        serialNumber: data.serialNumber,
        brand: data.brand,
        modelName: data.modelName,
        createdAt: timestamp,
        updatedAt: timestamp,
        purchase: {
          id: purchaseId,
          deviceId,
          ...data.purchase.create,
          createdAt: timestamp,
          updatedAt: timestamp,
        },
      };
    });
    const module = await Test.createTestingModule({
      imports: [
        AppModule.register(
          'postgresql://127.0.0.1:55433/devicecare_test',
          'https://exampleproject.supabase.co',
          14,
        ),
      ],
    })
      .overrideProvider(PrismaService)
      .useValue({
        staffProfile: { findUnique: findStaff },
        store: { findUnique: findStore, findMany: findStores },
        device: { create, findFirst: findDevice },
      })
      .overrideProvider(SupabaseTokenService)
      .useValue({ verify })
      .compile();
    app = module.createNestApplication({ logger: false });
    app.setGlobalPrefix('api');
    await app.init();
  });

  afterEach(async () => {
    await app?.close();
  });

  function postDevice() {
    return request(app!.getHttpServer()).post('/api/devices');
  }

  function expectNoRegistrationQueries() {
    expect(findStore).not.toHaveBeenCalled();
    expect(create).not.toHaveBeenCalled();
  }

  describe('GET /api/devices/lookup', () => {
    function getDevice(query = 'serialNumber=%20demo-123%20') {
      return request(app!.getHttpServer()).get(`/api/devices/lookup?${query}`);
    }

    it('normalizes the query and returns only the public device and purchase fields', async () => {
      const response = await getDevice()
        .set('Authorization', 'Bearer fictional-token')
        .expect(200);
      expect(response.body).toEqual({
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
      expect(verify).toHaveBeenCalledWith('fictional-token');
      expect(findStaff).toHaveBeenCalledWith(
        expect.objectContaining({ where: { authUserId } }),
      );
      expect(findDevice).toHaveBeenCalledTimes(1);
      expect(findDevice).toHaveBeenCalledWith({
        where: {
          serialNumber: 'DEMO-123',
          purchase: { is: { storeId: { in: [storeId] } } },
        },
        include: { purchase: true },
      });
      expectNoRegistrationQueries();
    });

    it('requires authentication before query validation or database access', async () => {
      const response = await getDevice('').expect(401);
      expect(response.body.message).toBe('A bearer token is required');
      expect(verify).not.toHaveBeenCalled();
      expect(findStaff).not.toHaveBeenCalled();
      expect(findDevice).not.toHaveBeenCalled();
    });

    it('rejects an expired token before database access', async () => {
      verify.mockRejectedValue(
        new errors.JWTExpired('Fictional expired token', {}),
      );
      await getDevice()
        .set('Authorization', 'Bearer fictional-token')
        .expect(401);
      expect(findStaff).not.toHaveBeenCalled();
      expect(findDevice).not.toHaveBeenCalled();
    });

    it('returns 503 when signing keys are unavailable', async () => {
      verify.mockRejectedValue(new errors.JWKSTimeout());
      const response = await getDevice()
        .set('Authorization', 'Bearer fictional-token')
        .expect(503);
      expect(response.body.message).toBe(
        'Authentication is temporarily unavailable',
      );
      expect(findStaff).not.toHaveBeenCalled();
      expect(findDevice).not.toHaveBeenCalled();
    });

    it.each([
      { name: 'missing', value: null },
      { name: 'inactive', value: { ...profile, isActive: false } },
    ])('denies a $name staff profile', async ({ value }) => {
      findStaff.mockResolvedValue(value);
      await getDevice()
        .set('Authorization', 'Bearer fictional-token')
        .expect(403);
      expect(findDevice).not.toHaveBeenCalled();
    });

    it.each([StaffRole.WAREHOUSE_STAFF, StaffRole.SUPPORT_STAFF])(
      'denies %s despite a matching store assignment',
      async (role) => {
        findStaff.mockResolvedValue({ ...profile, role });
        await getDevice()
          .set('Authorization', 'Bearer fictional-token')
          .expect(403);
        expect(findDevice).not.toHaveBeenCalled();
      },
    );

    it('allows Admin lookup without assignments while still requiring a purchase', async () => {
      findStaff.mockResolvedValue({
        ...profile,
        role: StaffRole.ADMIN,
        assignments: [],
      });
      await getDevice()
        .set('Authorization', 'Bearer fictional-token')
        .expect(200);
      expect(findDevice).toHaveBeenCalledWith({
        where: { serialNumber: 'DEMO-123', purchase: { isNot: null } },
        include: { purchase: true },
      });
    });

    it('returns the generic 404 when the scoped query finds nothing', async () => {
      findDevice.mockResolvedValue(null);
      const response = await getDevice()
        .set('Authorization', 'Bearer fictional-token')
        .expect(404);
      expect(response.body).toEqual({
        statusCode: 404,
        error: 'Not Found',
        message: 'Device not found',
      });
    });

    it('keeps staff without store assignments restricted', async () => {
      findStaff.mockResolvedValue({ ...profile, assignments: [] });
      findDevice.mockResolvedValue(null);
      await getDevice()
        .set('Authorization', 'Bearer fictional-token')
        .expect(404);
      expect(findDevice).toHaveBeenCalledWith({
        where: {
          serialNumber: 'DEMO-123',
          purchase: { is: { storeId: { in: [] } } },
        },
        include: { purchase: true },
      });
    });

    it.each([
      { name: 'missing serial', query: '' },
      { name: 'empty serial', query: 'serialNumber=' },
      { name: 'blank serial', query: 'serialNumber=%20%20' },
      { name: 'internal space', query: 'serialNumber=DEMO%20123' },
      { name: 'unsupported character', query: 'serialNumber=DEMO%2F123' },
      {
        name: 'non-ASCII uppercase expansion',
        query: 'serialNumber=DEMO-%C3%9F',
      },
      { name: 'overlong serial', query: `serialNumber=${'A'.repeat(101)}` },
      {
        name: 'repeated serial',
        query: 'serialNumber=DEMO-123&serialNumber=OTHER-123',
      },
      {
        name: 'client store scope',
        query: `serialNumber=DEMO-123&storeId=${otherStoreId}`,
      },
      { name: 'client role', query: 'serialNumber=DEMO-123&role=ADMIN' },
      {
        name: 'client identity',
        query: `serialNumber=DEMO-123&authUserId=${authUserId}`,
      },
    ])('rejects $name before querying devices', async ({ query }) => {
      const response = await getDevice(query)
        .set('Authorization', 'Bearer fictional-token')
        .expect(400);
      expect(response.body).toMatchObject({
        statusCode: 400,
        error: 'Bad Request',
        message: 'Request validation failed',
        details: expect.arrayContaining([
          expect.objectContaining({
            field: expect.any(String),
            message: expect.any(String),
          }),
        ]),
      });
      expect(findDevice).not.toHaveBeenCalled();
      expectNoRegistrationQueries();
    });

    it.each(['profile', 'device'] as const)(
      'hides internal details for a %s database failure',
      async (stage) => {
        const failure = new Error('Fictional private database details');
        if (stage === 'profile') findStaff.mockRejectedValue(failure);
        else findDevice.mockRejectedValue(failure);
        const response = await getDevice()
          .set('Authorization', 'Bearer fictional-token')
          .expect(500);
        expect(response.body).toEqual({
          statusCode: 500,
          message: 'Internal server error',
        });
        if (stage === 'profile') expect(findDevice).not.toHaveBeenCalled();
      },
    );

    it('rejects an unexpected missing purchase instead of returning incomplete success', async () => {
      findDevice.mockResolvedValue({ ...lookupDevice, purchase: null });
      await getDevice()
        .set('Authorization', 'Bearer fictional-token')
        .expect(500);
    });

    it('uses updated server-owned assignments on subsequent requests', async () => {
      await getDevice()
        .set('Authorization', 'Bearer fictional-token')
        .expect(200);
      findStaff.mockResolvedValue({
        ...profile,
        assignments: [{ storeId: otherStoreId }],
      });
      findDevice.mockResolvedValue(null);
      await getDevice()
        .set('Authorization', 'Bearer fictional-token')
        .expect(404);
      expect(findDevice).toHaveBeenNthCalledWith(2, {
        where: {
          serialNumber: 'DEMO-123',
          purchase: { is: { storeId: { in: [otherStoreId] } } },
        },
        include: { purchase: true },
      });
      expect(findStaff).toHaveBeenCalledTimes(2);
    });
  });

  describe('GET /api/devices/registration-stores', () => {
    function getStores() {
      return request(app!.getHttpServer()).get(
        '/api/devices/registration-stores',
      );
    }

    it('rejects unauthenticated lookup before verification or database access', async () => {
      const response = await getStores().expect(401);
      expect(response.body.message).toBe('A bearer token is required');
      expect(verify).not.toHaveBeenCalled();
      expect(findStaff).not.toHaveBeenCalled();
      expect(findStores).not.toHaveBeenCalled();
      expectNoRegistrationQueries();
    });

    it('rejects an invalid token before staff or store lookup', async () => {
      verify.mockRejectedValue(
        new errors.JWTExpired('Fictional expired token', {}),
      );
      await getStores()
        .set('Authorization', 'Bearer fictional-token')
        .expect(401);
      expect(findStaff).not.toHaveBeenCalled();
      expect(findStores).not.toHaveBeenCalled();
    });

    it.each([
      { name: 'missing', value: null },
      { name: 'inactive', value: { ...profile, isActive: false } },
    ])('denies a $name profile without listing stores', async ({ value }) => {
      findStaff.mockResolvedValue(value);
      await getStores()
        .set('Authorization', 'Bearer fictional-token')
        .expect(403);
      expect(findStores).not.toHaveBeenCalled();
    });

    it.each([StaffRole.WAREHOUSE_STAFF, StaffRole.SUPPORT_STAFF])(
      'denies %s despite a matching store assignment',
      async (role) => {
        findStaff.mockResolvedValue({ ...profile, role });
        await getStores()
          .set('Authorization', 'Bearer fictional-token')
          .expect(403);
        expect(findStores).not.toHaveBeenCalled();
        expectNoRegistrationQueries();
      },
    );

    it('returns 200 with only the server-assigned store selection', async () => {
      const response = await getStores()
        .set('Authorization', 'Bearer fictional-token')
        .expect(200);
      expect(response.body).toEqual([stores[0]]);
      expect(verify).toHaveBeenCalledWith('fictional-token');
      expect(findStaff).toHaveBeenCalledWith(
        expect.objectContaining({ where: { authUserId } }),
      );
      expect(findStores).toHaveBeenCalledWith({
        where: { id: { in: [storeId] } },
        select: { id: true, code: true, name: true },
        orderBy: { code: 'asc' },
      });
      expectNoRegistrationQueries();
    });

    it('lets Admin list all stores without assignments', async () => {
      findStaff.mockResolvedValue({
        ...profile,
        role: StaffRole.ADMIN,
        assignments: [],
      });
      findStores.mockResolvedValue(stores);
      const response = await getStores()
        .set('Authorization', 'Bearer fictional-token')
        .expect(200);
      expect(response.body).toEqual(stores);
      expect(findStores).toHaveBeenCalledWith(
        expect.objectContaining({ where: {} }),
      );
    });

    it('returns an empty 200 list for store staff with no assignments', async () => {
      findStaff.mockResolvedValue({ ...profile, assignments: [] });
      findStores.mockResolvedValue([]);
      const response = await getStores()
        .set('Authorization', 'Bearer fictional-token')
        .expect(200);
      expect(response.body).toEqual([]);
      expect(findStores).toHaveBeenCalledWith(
        expect.objectContaining({ where: { id: { in: [] } } }),
      );
    });

    it('ignores browser-supplied role, identity, and store scope', async () => {
      const response = await getStores()
        .set('Authorization', 'Bearer fictional-token')
        .query({ role: 'ADMIN', authUserId: staffId, storeId: otherStoreId })
        .expect(200);
      expect(response.body).toEqual([stores[0]]);
      expect(findStores).toHaveBeenCalledWith(
        expect.objectContaining({ where: { id: { in: [storeId] } } }),
      );
    });

    it('returns 503 for signing-key discovery failure without listing stores', async () => {
      verify.mockRejectedValue(new errors.JWKSTimeout());
      const response = await getStores()
        .set('Authorization', 'Bearer fictional-token')
        .expect(503);
      expect(response.body.message).toBe(
        'Authentication is temporarily unavailable',
      );
      expect(findStaff).not.toHaveBeenCalled();
      expect(findStores).not.toHaveBeenCalled();
    });

    it.each(['profile', 'stores'] as const)(
      'returns a generic 500 for a %s lookup failure',
      async (stage) => {
        const failure = new Error('Fictional private database details');
        if (stage === 'profile') findStaff.mockRejectedValue(failure);
        else findStores.mockRejectedValue(failure);
        const response = await getStores()
          .set('Authorization', 'Bearer fictional-token')
          .expect(500);
        expect(response.body).toEqual({
          statusCode: 500,
          message: 'Internal server error',
        });
        if (stage === 'profile') expect(findStores).not.toHaveBeenCalled();
      },
    );

    it('uses changed store assignments on subsequent HTTP requests', async () => {
      const first = await getStores()
        .set('Authorization', 'Bearer fictional-token')
        .expect(200);
      expect(first.body).toEqual([stores[0]]);
      findStaff.mockResolvedValue({
        ...profile,
        assignments: [{ storeId: otherStoreId }],
      });
      findStores.mockResolvedValue([stores[1]]);
      const second = await getStores()
        .set('Authorization', 'Bearer fictional-token')
        .expect(200);
      expect(second.body).toEqual([stores[1]]);
      expect(findStaff).toHaveBeenCalledTimes(2);
      expect(findStores).toHaveBeenNthCalledWith(
        2,
        expect.objectContaining({
          where: { id: { in: [otherStoreId] } },
        }),
      );
    });
  });

  it('rejects a missing token before verification or any database access', async () => {
    const response = await postDevice().send(input).expect(401);
    expect(response.body.message).toBe('A bearer token is required');
    expect(verify).not.toHaveBeenCalled();
    expect(findStaff).not.toHaveBeenCalled();
    expectNoRegistrationQueries();
  });

  it('rejects an invalid token before any database access', async () => {
    verify.mockRejectedValue(
      new errors.JWTExpired('Fictional private token details', {}),
    );
    const response = await postDevice()
      .set('Authorization', 'Bearer fictional-token')
      .send(input)
      .expect(401);
    expect(response.body.message).toBe('Invalid or expired access token');
    expect(findStaff).not.toHaveBeenCalled();
    expectNoRegistrationQueries();
  });

  it('returns 503 when token verification cannot obtain signing keys', async () => {
    verify.mockRejectedValue(new errors.JWKSTimeout());
    const response = await postDevice()
      .set('Authorization', 'Bearer fictional-token')
      .send(input)
      .expect(503);
    expect(response.body.message).toBe(
      'Authentication is temporarily unavailable',
    );
    expect(findStaff).not.toHaveBeenCalled();
    expectNoRegistrationQueries();
  });

  it.each([
    { name: 'missing', value: null },
    { name: 'inactive', value: { ...profile, isActive: false } },
  ])(
    'denies a $name staff profile before registration queries',
    async ({ value }) => {
      findStaff.mockResolvedValue(value);
      const response = await postDevice()
        .set('Authorization', 'Bearer fictional-token')
        .send(input)
        .expect(403);
      expect(response.body.message).toBe('Staff access is not enabled');
      expectNoRegistrationQueries();
    },
  );

  it('returns 201 with normalized data, the linked purchase, and a date-only value', async () => {
    const response = await postDevice()
      .set('Authorization', 'Bearer fictional-token')
      .send(input)
      .expect(201);
    expect(response.body).toEqual({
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
    expect(verify).toHaveBeenCalledWith('fictional-token');
    expect(findStaff).toHaveBeenCalledWith(
      expect.objectContaining({ where: { authUserId } }),
    );
    expect(findStore).toHaveBeenCalledWith({
      where: { id: storeId },
      select: { id: true },
    });
    expect(create).toHaveBeenCalledTimes(1);
    expect(create).toHaveBeenCalledWith({
      data: {
        serialNumber: 'DEMO-123',
        brand: 'Fictional Devices',
        modelName: 'Demo Phone',
        purchase: {
          create: {
            storeId,
            purchasedOn: new Date('2026-12-02T00:00:00.000Z'),
            warrantyMonths: 12,
          },
        },
      },
      include: { purchase: true },
    });
  });

  it('allows Admin to register in a store without an assignment', async () => {
    findStaff.mockResolvedValue({
      ...profile,
      role: StaffRole.ADMIN,
      assignments: [],
    });
    findStore.mockResolvedValue({ id: otherStoreId });
    const response = await postDevice()
      .set('Authorization', 'Bearer fictional-token')
      .send({ ...input, storeId: otherStoreId })
      .expect(201);
    expect(response.body.purchase.storeId).toBe(otherStoreId);
    expect(create).toHaveBeenCalledTimes(1);
  });

  it.each([StaffRole.WAREHOUSE_STAFF, StaffRole.SUPPORT_STAFF])(
    'denies %s even with a target-store assignment',
    async (role) => {
      findStaff.mockResolvedValue({ ...profile, role });
      await postDevice()
        .set('Authorization', 'Bearer fictional-token')
        .send(input)
        .expect(403);
      expectNoRegistrationQueries();
    },
  );

  it('denies cross-store registration despite a browser-supplied Admin query value', async () => {
    await postDevice()
      .set('Authorization', 'Bearer fictional-token')
      .query({ role: 'ADMIN', authUserId: staffId })
      .send({ ...input, storeId: otherStoreId })
      .expect(403);
    expectNoRegistrationQueries();
  });

  it('denies store staff with no assigned stores', async () => {
    findStaff.mockResolvedValue({ ...profile, assignments: [] });
    await postDevice()
      .set('Authorization', 'Bearer fictional-token')
      .send(input)
      .expect(403);
    expectNoRegistrationQueries();
  });

  it.each([
    { field: 'serialNumber', value: 'DC 123', errorField: 'serialNumber' },
    { field: 'purchasedOn', value: '2026-02-30', errorField: 'purchasedOn' },
    { field: 'warrantyMonths', value: 0, errorField: 'warrantyMonths' },
    { field: 'warrantyMonths', value: '12', errorField: 'warrantyMonths' },
    { field: 'brand', value: undefined, errorField: 'brand' },
    { field: 'role', value: 'ADMIN', errorField: '' },
  ])(
    'rejects invalid $field=$value with field details before registration queries',
    async ({ field, value, errorField }) => {
      const response = await postDevice()
        .set('Authorization', 'Bearer fictional-token')
        .send({ ...input, [field]: value })
        .expect(400);
      expect(response.body).toMatchObject({
        statusCode: 400,
        error: 'Bad Request',
        message: 'Request validation failed',
        details: expect.arrayContaining([
          expect.objectContaining({
            field: errorField,
            message: expect.any(String),
          }),
        ]),
      });
      expectNoRegistrationQueries();
    },
  );

  it('reports multiple validation failures together', async () => {
    const response = await postDevice()
      .set('Authorization', 'Bearer fictional-token')
      .send({ ...input, brand: ' ', warrantyMonths: -1 })
      .expect(400);
    expect(response.body.details).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ field: 'brand' }),
        expect.objectContaining({ field: 'warrantyMonths' }),
      ]),
    );
    expectNoRegistrationQueries();
  });

  it('runs authentication before the body validation pipe', async () => {
    const response = await postDevice().send({}).expect(401);
    expect(response.body.message).toBe('A bearer token is required');
    expect(findStaff).not.toHaveBeenCalled();
    expectNoRegistrationQueries();
  });

  it('returns 404 for a missing authorised store without attempting creation', async () => {
    findStore.mockResolvedValue(null);
    const response = await postDevice()
      .set('Authorization', 'Bearer fictional-token')
      .send(input)
      .expect(404);
    expect(response.body.message).toBe('Store not found');
    expect(create).not.toHaveBeenCalled();
  });

  it('returns a generic 409 for a duplicate serial instead of exposing database details', async () => {
    create.mockRejectedValue(
      new Prisma.PrismaClientKnownRequestError(
        'Fictional private duplicate details',
        {
          code: 'P2002',
          clientVersion: Prisma.prismaVersion.client,
          meta: { target: ['serialNumber'] },
        },
      ),
    );
    const response = await postDevice()
      .set('Authorization', 'Bearer fictional-token')
      .send(input)
      .expect(409);
    expect(response.body).toEqual({
      statusCode: 409,
      error: 'Conflict',
      message: 'Device registration conflicts with an existing record',
    });
  });

  it.each(['lookup', 'write'] as const)(
    'returns a generic 500 for unexpected database %s failure',
    async (stage) => {
      const failure = new Error(
        'Fictional private database connection details',
      );
      if (stage === 'lookup') findStore.mockRejectedValue(failure);
      else create.mockRejectedValue(failure);
      const response = await postDevice()
        .set('Authorization', 'Bearer fictional-token')
        .send(input)
        .expect(500);
      expect(response.body).toEqual({
        statusCode: 500,
        message: 'Internal server error',
      });
      if (stage === 'lookup') expect(create).not.toHaveBeenCalled();
    },
  );
});

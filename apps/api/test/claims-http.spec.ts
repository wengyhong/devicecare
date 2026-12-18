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
import type { Prisma } from '../src/generated/prisma/client.js';
import {
  ClaimHistoryAction,
  ClaimStatus,
  ClaimType,
  StaffRole,
} from '../src/generated/prisma/enums.js';

describe('Claims HTTP endpoints', () => {
  const timestamp = new Date('2026-12-03T04:00:00.000Z');
  const authUserId = '11111111-1111-4111-8111-111111111111';
  const staffId = '22222222-2222-4222-8222-222222222222';
  const storeId = '33333333-3333-4333-8333-333333333333';
  const purchaseId = '44444444-4444-4444-8444-444444444444';
  const profile = {
    id: staffId,
    role: StaffRole.STORE_STAFF as StaffRole,
    isActive: true,
    assignments: [{ storeId }],
  };
  const purchase = {
    id: purchaseId,
    storeId,
    purchasedOn: new Date('2026-12-01T00:00:00Z'),
    warrantyMonths: 12,
  };
  const input = {
    purchaseRecordId: purchaseId,
    type: ClaimType.WARRANTY,
    description: ' Fictional device does not power on. ',
  };
  const saved = {
    id: '55555555-5555-4555-8555-555555555555',
    purchaseRecordId: purchaseId,
    type: ClaimType.WARRANTY as ClaimType,
    description: input.description.trim(),
    submittedById: staffId,
    assignedAssessorId: null,
    status: ClaimStatus.SUBMITTED,
    version: 1,
    resolvedAt: null,
    createdAt: timestamp,
    updatedAt: timestamp,
  };
  const claims: SupabaseTokenClaims = {
    sub: authUserId,
    session_id: '66666666-6666-4666-8666-666666666666',
    role: 'authenticated',
    is_anonymous: false,
    iat: Math.floor(timestamp.getTime() / 1000),
    exp: Math.floor(timestamp.getTime() / 1000) + 300,
  };
  const verify = jest.fn<(token: string) => Promise<SupabaseTokenClaims>>();
  const findStaff =
    jest.fn<(query: unknown) => Promise<typeof profile | null>>();
  const findPurchase =
    jest.fn<(query: unknown) => Promise<typeof purchase | null>>();
  const create = jest.fn<(query: unknown) => Promise<typeof saved>>();
  const outboxCreate = jest.fn<(query: unknown) => Promise<unknown>>();
  const tx = {
    claim: { create },
    outboxEvent: { create: outboxCreate },
  } as unknown as Prisma.TransactionClient;
  const summary = {
    id: saved.id,
    type: saved.type,
    status: saved.status,
    createdAt: timestamp,
    purchaseRecord: {
      device: { serialNumber: 'DEMO-123' },
      store: { code: 'KL001', name: 'Fictional Store' },
    },
  };
  const findMany = jest.fn<(query: unknown) => Promise<(typeof summary)[]>>();
  const details = {
    id: saved.id,
    type: saved.type,
    status: saved.status as ClaimStatus,
    description: saved.description,
    version: saved.version,
    createdAt: timestamp,
    updatedAt: timestamp,
    resolvedAt: null as Date | null,
    assignedAssessor: null as { id: string; displayName: string } | null,
    decision: null,
    history: [],
    assessment: null as {
      id: string;
      assessorId: string;
      findings: string;
      createdAt: Date;
      assessor: { id: string; displayName: string };
    } | null,
    purchaseRecord: {
      id: purchaseId,
      purchasedOn: new Date('2024-02-29T00:00:00Z'),
      warrantyMonths: 12,
      device: {
        serialNumber: 'DEMO-123',
        brand: 'Fictional Devices',
        modelName: 'Demo Phone',
      },
      store: { code: 'KL001', name: 'Fictional Store' },
    },
  };
  const findDetail =
    jest.fn<(query: unknown) => Promise<typeof details | null>>();
  const count = jest.fn<(query: unknown) => Promise<number>>();
  const transaction =
    jest.fn<
      (
        queries:
          | Promise<unknown>[]
          | ((tx: Prisma.TransactionClient) => Promise<unknown>),
        options?: unknown,
      ) => Promise<unknown>
    >();
  let app: INestApplication | undefined;

  beforeEach(async () => {
    app = undefined;
    jest.useFakeTimers({
      now: timestamp,
      doNotFake: [
        'hrtime',
        'nextTick',
        'performance',
        'queueMicrotask',
        'setImmediate',
        'clearImmediate',
        'setInterval',
        'clearInterval',
        'setTimeout',
        'clearTimeout',
      ],
    });
    verify.mockReset().mockResolvedValue(claims);
    findStaff.mockReset().mockResolvedValue(profile);
    findPurchase.mockReset().mockResolvedValue(purchase);
    create.mockReset().mockResolvedValue(saved);
    outboxCreate
      .mockReset()
      .mockResolvedValue({ id: 'fictional-outbox-event' });
    findDetail.mockReset().mockResolvedValue(details);
    findMany.mockReset().mockResolvedValue([summary]);
    count.mockReset().mockResolvedValue(3);
    transaction
      .mockReset()
      .mockImplementation((queries) =>
        Array.isArray(queries) ? Promise.all(queries) : queries(tx),
      );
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
        purchaseRecord: { findFirst: findPurchase },
        claim: { create, findMany, count, findFirst: findDetail },
        $transaction: transaction,
      })
      .overrideProvider(SupabaseTokenService)
      .useValue({ verify })
      .compile();
    app = module.createNestApplication({ logger: false });
    app.setGlobalPrefix('api');
    await app.init();
  });

  afterEach(async () => {
    try {
      await app?.close();
    } finally {
      jest.useRealTimers();
    }
  });

  function post() {
    return request(app!.getHttpServer()).post('/api/claims');
  }

  it('returns a generic 500 when saving the outbox event fails instead of acknowledging submission', async () => {
    outboxCreate.mockRejectedValue(
      new Error('Private outbox database details'),
    );
    const response = await post()
      .set('Authorization', 'Bearer fictional-token')
      .send(input)
      .expect(500);
    expect(response.body).toEqual({
      statusCode: 500,
      message: 'Internal server error',
    });
    expect(create).toHaveBeenCalledTimes(1);
    expect(outboxCreate).toHaveBeenCalledTimes(1);
  });

  describe('Append-only application history boundary', () => {
    it.each([
      { method: 'post', suffix: '/history' },
      { method: 'patch', suffix: '/history' },
      { method: 'delete', suffix: '/history' },
      {
        method: 'patch',
        suffix: '/history/99999999-9999-4999-8999-999999999999',
      },
      {
        method: 'delete',
        suffix: '/history/99999999-9999-4999-8999-999999999999',
      },
    ] as const)(
      'does not expose $method $suffix even to admins',
      async ({ method, suffix }) => {
        findStaff.mockResolvedValue({ ...profile, role: StaffRole.ADMIN });
        const client = request(app!.getHttpServer());
        await client[method](`/api/claims/${saved.id}${suffix}`)
          .set('Authorization', 'Bearer fictional-token')
          .send({ changes: { forged: true }, actorId: profile.id })
          .expect(404);
        expect(create).not.toHaveBeenCalled();
        expect(transaction).not.toHaveBeenCalled();
      },
    );
  });

  describe('GET /api/claims/:id', () => {
    function get(id = saved.id) {
      return request(app!.getHttpServer()).get(`/api/claims/${id}`);
    }

    it('returns the full public detail contract with correctly mapped fields and dates', async () => {
      const response = await get()
        .set('Authorization', 'Bearer fictional-token')
        .expect(200);
      expect(response.body).toEqual({
        id: saved.id,
        type: ClaimType.WARRANTY,
        status: ClaimStatus.SUBMITTED,
        description: saved.description,
        version: 1,
        createdAt: '2026-12-03T04:00:00.000Z',
        updatedAt: '2026-12-03T04:00:00.000Z',
        resolvedAt: null,
        assignedAssessor: null,
        decision: null,
        completion: null,
        assessment: null,
        purchase: {
          id: purchaseId,
          purchasedOn: '2024-02-29',
          warrantyMonths: 12,
          device: {
            serialNumber: 'DEMO-123',
            brand: 'Fictional Devices',
            modelName: 'Demo Phone',
          },
          store: { code: 'KL001', name: 'Fictional Store' },
        },
      });
      expect(verify).toHaveBeenCalledWith('fictional-token');
      expect(findStaff).toHaveBeenCalledWith(
        expect.objectContaining({ where: { authUserId } }),
      );
      expect(findDetail).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            AND: [
              { purchaseRecord: { storeId: { in: [storeId] } } },
              { id: saved.id },
            ],
          },
        }),
      );
      expect(create).not.toHaveBeenCalled();
      expect(findMany).not.toHaveBeenCalled();
      expect(findPurchase).not.toHaveBeenCalled();
    });

    it('returns the current assessor without leaking unrelated profile fields', async () => {
      const assessor = {
        id: staffId,
        displayName: 'Fictional Warehouse Staff',
        authUserId: 'fictional-private-auth-id',
        role: StaffRole.WAREHOUSE_STAFF,
      };
      findDetail.mockResolvedValue({ ...details, assignedAssessor: assessor });
      const response = await get()
        .set('Authorization', 'Bearer fictional-token')
        .expect(200);
      expect(response.body.assignedAssessor).toEqual({
        id: staffId,
        displayName: 'Fictional Warehouse Staff',
      });
    });

    it('returns saved assessment findings with only the recorded assessor public fields', async () => {
      const assessment = {
        id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
        assessorId: staffId,
        findings: 'Fictional device findings.\nSecond line.',
        createdAt: new Date('2026-12-04T12:00:00.123+08:00'),
        assessor: {
          id: staffId,
          displayName: 'Fictional Warehouse Staff',
          authUserId: 'private-auth-identity',
        },
        claimId: saved.id,
      };
      findDetail.mockResolvedValue({
        ...details,
        status: ClaimStatus.DECISION_PENDING,
        assessment,
      });
      const response = await get()
        .set('Authorization', 'Bearer fictional-token')
        .expect(200);
      expect(response.body.assessment).toEqual({
        id: assessment.id,
        assessorId: staffId,
        findings: assessment.findings,
        createdAt: '2026-12-04T04:00:00.123Z',
        assessor: { id: staffId, displayName: 'Fictional Warehouse Staff' },
      });
    });

    it('formats a resolved claim without dropping its version or resolution timestamp', async () => {
      findDetail.mockResolvedValue({
        ...details,
        status: ClaimStatus.RESOLVED,
        version: 5,
        resolvedAt: new Date('2026-12-04T12:34:56.123+08:00'),
      });
      const response = await get()
        .set('Authorization', 'Bearer fictional-token')
        .expect(200);
      expect(response.body).toMatchObject({
        status: 'RESOLVED',
        version: 5,
        resolvedAt: '2026-12-04T04:34:56.123Z',
      });
    });

    it('authenticates before UUID validation or database access', async () => {
      await get('not-a-uuid').expect(401);
      expect(verify).not.toHaveBeenCalled();
      expect(findStaff).not.toHaveBeenCalled();
      expect(findDetail).not.toHaveBeenCalled();
    });

    it.each(['not-a-uuid', '123', '55555555-5555-4555-8555-invalidvalue'])(
      'rejects malformed claim UUID %s before querying details',
      async (id) => {
        await get(id)
          .set('Authorization', 'Bearer fictional-token')
          .expect(400);
        expect(findDetail).not.toHaveBeenCalled();
      },
    );

    it('rejects an expired token without reading a claim', async () => {
      verify.mockRejectedValue(
        new errors.JWTExpired('Fictional expired token', {}),
      );
      await get().set('Authorization', 'Bearer fictional-token').expect(401);
      expect(findStaff).not.toHaveBeenCalled();
      expect(findDetail).not.toHaveBeenCalled();
    });

    it('returns 503 when signing keys are unavailable', async () => {
      verify.mockRejectedValue(new errors.JWKSTimeout());
      await get().set('Authorization', 'Bearer fictional-token').expect(503);
      expect(findStaff).not.toHaveBeenCalled();
      expect(findDetail).not.toHaveBeenCalled();
    });

    it.each([
      { name: 'missing', value: null },
      { name: 'inactive', value: { ...profile, isActive: false } },
    ])(
      'denies a $name staff profile before querying details',
      async ({ value }) => {
        findStaff.mockResolvedValue(value);
        await get().set('Authorization', 'Bearer fictional-token').expect(403);
        expect(findDetail).not.toHaveBeenCalled();
      },
    );

    it.each([
      { role: StaffRole.ADMIN, scope: {} },
      {
        role: StaffRole.SUPPORT_STAFF,
        scope: { purchaseRecord: { storeId: { in: [storeId] } } },
      },
      {
        role: StaffRole.WAREHOUSE_STAFF,
        scope: { assignedAssessorId: staffId },
      },
    ])(
      'preserves the exact target ID and $role scope',
      async ({ role, scope }) => {
        findStaff.mockResolvedValue({ ...profile, role });
        await get().set('Authorization', 'Bearer fictional-token').expect(200);
        expect(findDetail).toHaveBeenCalledWith(
          expect.objectContaining({
            where: { AND: [scope, { id: saved.id }] },
          }),
        );
      },
    );

    it('returns the generic 404 for a missing or inaccessible claim', async () => {
      findDetail.mockResolvedValue(null);
      const response = await get()
        .set('Authorization', 'Bearer fictional-token')
        .expect(404);
      expect(response.body).toEqual({
        statusCode: 404,
        error: 'Not Found',
        message: 'Claim not found',
      });
    });

    it('keeps staff with no assigned stores restricted', async () => {
      findStaff.mockResolvedValue({ ...profile, assignments: [] });
      findDetail.mockResolvedValue(null);
      await get().set('Authorization', 'Bearer fictional-token').expect(404);
      expect(findDetail).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            AND: [
              { purchaseRecord: { storeId: { in: [] } } },
              { id: saved.id },
            ],
          },
        }),
      );
    });

    it('does not trust browser-supplied role or store authority', async () => {
      await get()
        .query({ role: 'ADMIN', storeId: 'another-store', staffId: authUserId })
        .set('Authorization', 'Bearer fictional-token')
        .expect(200);
      expect(findDetail).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            AND: [
              { purchaseRecord: { storeId: { in: [storeId] } } },
              { id: saved.id },
            ],
          },
        }),
      );
    });

    it('uses fresh store assignments on subsequent requests', async () => {
      await get().set('Authorization', 'Bearer fictional-token').expect(200);
      const otherStoreId = '77777777-7777-4777-8777-777777777777';
      findStaff.mockResolvedValue({
        ...profile,
        assignments: [{ storeId: otherStoreId }],
      });
      findDetail.mockResolvedValue(null);
      await get().set('Authorization', 'Bearer fictional-token').expect(404);
      expect(findStaff).toHaveBeenCalledTimes(2);
      expect(findDetail).toHaveBeenNthCalledWith(
        2,
        expect.objectContaining({
          where: {
            AND: [
              { purchaseRecord: { storeId: { in: [otherStoreId] } } },
              { id: saved.id },
            ],
          },
        }),
      );
    });

    it.each(['profile', 'details'] as const)(
      'hides private details on a %s database failure',
      async (stage) => {
        const failure = new Error('Fictional private database failure');
        if (stage === 'profile') findStaff.mockRejectedValue(failure);
        else findDetail.mockRejectedValue(failure);
        const response = await get()
          .set('Authorization', 'Bearer fictional-token')
          .expect(500);
        expect(response.body).toEqual({
          statusCode: 500,
          message: 'Internal server error',
        });
        if (stage === 'profile') expect(findDetail).not.toHaveBeenCalled();
      },
    );
  });

  describe('GET /api/claims', () => {
    function get(query = '') {
      return request(app!.getHttpServer()).get(`/api/claims${query}`);
    }
    function expectNoList() {
      expect(findMany).not.toHaveBeenCalled();
      expect(count).not.toHaveBeenCalled();
      expect(transaction).not.toHaveBeenCalled();
    }

    it('returns the explicit summary contract and default pagination', async () => {
      const response = await get()
        .set('Authorization', 'Bearer fictional-token')
        .expect(200);
      expect(response.body).toEqual({
        items: [
          {
            id: saved.id,
            type: saved.type,
            status: saved.status,
            createdAt: '2026-12-03T04:00:00.000Z',
            serialNumber: 'DEMO-123',
            store: { code: 'KL001', name: 'Fictional Store' },
          },
        ],
        total: 3,
        page: 1,
        pageSize: 20,
      });
      expect(findMany).toHaveBeenCalledWith(
        expect.objectContaining({ skip: 0, take: 20 }),
      );
      expect(create).not.toHaveBeenCalled();
      expect(findPurchase).not.toHaveBeenCalled();
    });

    it('normalizes query strings and preserves the status and staff scope in both queries', async () => {
      const response = await get('?page=2&pageSize=1&status=SUBMITTED')
        .set('Authorization', 'Bearer fictional-token')
        .expect(200);
      expect(response.body).toMatchObject({ page: 2, pageSize: 1, total: 3 });
      const where = {
        AND: [
          { purchaseRecord: { storeId: { in: [storeId] } } },
          { status: ClaimStatus.SUBMITTED },
        ],
      };
      expect(findMany).toHaveBeenCalledWith(
        expect.objectContaining({ where, skip: 1, take: 1 }),
      );
      expect(count).toHaveBeenCalledWith({ where });
      expect(verify).toHaveBeenCalledWith('fictional-token');
      expect(findStaff).toHaveBeenCalledWith(
        expect.objectContaining({ where: { authUserId } }),
      );
    });

    it('authenticates before query validation or database access', async () => {
      await get('?page=invalid').expect(401);
      expect(verify).not.toHaveBeenCalled();
      expect(findStaff).not.toHaveBeenCalled();
      expectNoList();
    });

    it('rejects an expired token before listing claims', async () => {
      verify.mockRejectedValue(
        new errors.JWTExpired('Fictional expired token', {}),
      );
      await get().set('Authorization', 'Bearer fictional-token').expect(401);
      expect(findStaff).not.toHaveBeenCalled();
      expectNoList();
    });

    it('returns 503 when signing keys are unavailable', async () => {
      verify.mockRejectedValue(new errors.JWKSTimeout());
      await get().set('Authorization', 'Bearer fictional-token').expect(503);
      expect(findStaff).not.toHaveBeenCalled();
      expectNoList();
    });

    it.each([
      { name: 'missing', value: null },
      { name: 'inactive', value: { ...profile, isActive: false } },
    ])('denies a $name profile before listing', async ({ value }) => {
      findStaff.mockResolvedValue(value);
      await get().set('Authorization', 'Bearer fictional-token').expect(403);
      expectNoList();
    });

    it.each([
      { role: StaffRole.ADMIN, scope: {} },
      {
        role: StaffRole.SUPPORT_STAFF,
        scope: { purchaseRecord: { storeId: { in: [storeId] } } },
      },
      {
        role: StaffRole.WAREHOUSE_STAFF,
        scope: { assignedAssessorId: staffId },
      },
    ])(
      'uses the server-resolved $role scope in both queries',
      async ({ role, scope }) => {
        findStaff.mockResolvedValue({ ...profile, role });
        await get().set('Authorization', 'Bearer fictional-token').expect(200);
        const where = { AND: [scope, {}] };
        expect(findMany).toHaveBeenCalledWith(
          expect.objectContaining({ where }),
        );
        expect(count).toHaveBeenCalledWith({ where });
      },
    );

    it('returns an empty list and count for staff with no assignments', async () => {
      findStaff.mockResolvedValue({ ...profile, assignments: [] });
      findMany.mockResolvedValue([]);
      count.mockResolvedValue(0);
      const response = await get()
        .set('Authorization', 'Bearer fictional-token')
        .expect(200);
      expect(response.body).toEqual({
        items: [],
        total: 0,
        page: 1,
        pageSize: 20,
      });
      expect(count).toHaveBeenCalledWith({
        where: { AND: [{ purchaseRecord: { storeId: { in: [] } } }, {}] },
      });
    });

    it.each([
      'page=0',
      'page=10001',
      'pageSize=101',
      'pageSize=1.5',
      'status=UNKNOWN',
      'page=1&page=2',
      'role=ADMIN',
      `staffId=${staffId}`,
      `storeId=${storeId}`,
    ])(
      'rejects invalid or scope-changing query %s before listing',
      async (query) => {
        const response = await get(`?${query}`)
          .set('Authorization', 'Bearer fictional-token')
          .expect(400);
        expect(response.body.message).toBe('Request validation failed');
        expectNoList();
      },
    );

    it('returns an empty out-of-range page while preserving its total', async () => {
      findMany.mockResolvedValue([]);
      const response = await get('?page=10')
        .set('Authorization', 'Bearer fictional-token')
        .expect(200);
      expect(response.body).toEqual({
        items: [],
        total: 3,
        page: 10,
        pageSize: 20,
      });
    });

    it.each(['profile', 'items', 'count', 'transaction'])(
      'returns a safe 500 for %s failure without partial data',
      async (stage) => {
        const failure = new Error('Fictional private database failure');
        if (stage === 'profile') findStaff.mockRejectedValue(failure);
        else if (stage === 'items') findMany.mockRejectedValue(failure);
        else if (stage === 'count') count.mockRejectedValue(failure);
        else transaction.mockRejectedValue(failure);
        const response = await get()
          .set('Authorization', 'Bearer fictional-token')
          .expect(500);
        expect(response.body).toEqual({
          statusCode: 500,
          message: 'Internal server error',
        });
        if (stage === 'profile') expectNoList();
      },
    );
  });

  it.each([ClaimType.RETURN, ClaimType.WARRANTY])(
    'returns 201 for an eligible %s with normalized input and a nested audit entry',
    async (type) => {
      create.mockResolvedValue({ ...saved, type });
      const response = await post()
        .set('Authorization', 'Bearer fictional-token')
        .send({ ...input, type })
        .expect(201);
      expect(response.body).toEqual({
        id: saved.id,
        purchaseRecordId: purchaseId,
        type,
        status: ClaimStatus.SUBMITTED,
        description: input.description.trim(),
        version: 1,
        createdAt: '2026-12-03T04:00:00.000Z',
      });
      expect(verify).toHaveBeenCalledWith('fictional-token');
      expect(findStaff).toHaveBeenCalledWith(
        expect.objectContaining({ where: { authUserId } }),
      );
      expect(findPurchase).toHaveBeenCalledWith({
        where: { id: purchaseId, storeId: { in: [storeId] } },
        select: {
          id: true,
          storeId: true,
          purchasedOn: true,
          warrantyMonths: true,
        },
      });
      expect(create).toHaveBeenCalledTimes(1);
      expect(create).toHaveBeenCalledWith({
        data: {
          purchaseRecordId: purchaseId,
          submittedById: staffId,
          type,
          description: input.description.trim(),
          status: ClaimStatus.SUBMITTED,
          version: 1,
          history: {
            create: {
              actorId: staffId,
              claimVersion: 1,
              action: ClaimHistoryAction.CLAIM_SUBMITTED,
              fromStatus: null,
              toStatus: ClaimStatus.SUBMITTED,
              changes: {
                purchaseRecordId: purchaseId,
                type,
                description: input.description.trim(),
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

  it('authenticates before body validation or database access', async () => {
    await post().send({}).expect(401);
    expect(verify).not.toHaveBeenCalled();
    expect(findStaff).not.toHaveBeenCalled();
    expect(findPurchase).not.toHaveBeenCalled();
    expect(create).not.toHaveBeenCalled();
  });

  it('rejects an expired token before database access', async () => {
    verify.mockRejectedValue(
      new errors.JWTExpired('Fictional expired token', {}),
    );
    await post()
      .set('Authorization', 'Bearer fictional-token')
      .send(input)
      .expect(401);
    expect(findStaff).not.toHaveBeenCalled();
    expect(findPurchase).not.toHaveBeenCalled();
    expect(create).not.toHaveBeenCalled();
  });

  it('returns 503 when verification cannot obtain signing keys', async () => {
    verify.mockRejectedValue(new errors.JWKSTimeout());
    const response = await post()
      .set('Authorization', 'Bearer fictional-token')
      .send(input)
      .expect(503);
    expect(response.body.message).toBe(
      'Authentication is temporarily unavailable',
    );
    expect(findStaff).not.toHaveBeenCalled();
    expect(findPurchase).not.toHaveBeenCalled();
    expect(create).not.toHaveBeenCalled();
  });

  it.each([
    { name: 'missing', value: null },
    { name: 'inactive', value: { ...profile, isActive: false } },
  ])(
    'denies a $name profile without purchase access or writes',
    async ({ value }) => {
      findStaff.mockResolvedValue(value);
      await post()
        .set('Authorization', 'Bearer fictional-token')
        .send(input)
        .expect(403);
      expect(findPurchase).not.toHaveBeenCalled();
      expect(create).not.toHaveBeenCalled();
    },
  );

  it.each([StaffRole.WAREHOUSE_STAFF, StaffRole.SUPPORT_STAFF])(
    'denies %s despite matching assignments',
    async (role) => {
      findStaff.mockResolvedValue({ ...profile, role });
      await post()
        .set('Authorization', 'Bearer fictional-token')
        .send(input)
        .expect(403);
      expect(findPurchase).not.toHaveBeenCalled();
      expect(create).not.toHaveBeenCalled();
    },
  );

  it('permits Admin submission without store assignments and keeps the requested purchase ID', async () => {
    findStaff.mockResolvedValue({
      ...profile,
      role: StaffRole.ADMIN,
      assignments: [],
    });
    await post()
      .set('Authorization', 'Bearer fictional-token')
      .send(input)
      .expect(201);
    expect(findPurchase).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: purchaseId } }),
    );
  });

  it('returns 404 for a missing or inaccessible purchase without writing', async () => {
    findPurchase.mockResolvedValue(null);
    const response = await post()
      .set('Authorization', 'Bearer fictional-token')
      .send(input)
      .expect(404);
    expect(response.body).toEqual({
      statusCode: 404,
      error: 'Not Found',
      message: 'Purchase not found',
    });
    expect(create).not.toHaveBeenCalled();
  });

  it('does not accept browser role or store scope in URL parameters as authority', async () => {
    findPurchase.mockResolvedValue(null);
    await post()
      .query({ role: 'ADMIN', storeId: purchase.storeId, staffId })
      .set('Authorization', 'Bearer fictional-token')
      .send(input)
      .expect(404);
    expect(findPurchase).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: purchaseId, storeId: { in: [storeId] } },
      }),
    );
    expect(create).not.toHaveBeenCalled();
  });

  it.each([
    {
      field: 'purchaseRecordId',
      value: 'invalid',
      errorField: 'purchaseRecordId',
    },
    { field: 'type', value: 'REPAIR', errorField: 'type' },
    { field: 'description', value: ' ', errorField: 'description' },
    { field: 'description', value: undefined, errorField: 'description' },
    { field: 'status', value: 'RESOLVED', errorField: '' },
    { field: 'submittedById', value: staffId, errorField: '' },
    { field: 'storeId', value: storeId, errorField: '' },
    { field: 'evaluationDate', value: '2026-12-01', errorField: '' },
    { field: 'eligible', value: true, errorField: '' },
    { field: 'version', value: 99, errorField: '' },
  ])(
    'rejects invalid or server-owned $field before purchase access or writes',
    async ({ field, value, errorField }) => {
      const response = await post()
        .set('Authorization', 'Bearer fictional-token')
        .send({ ...input, [field]: value })
        .expect(400);
      expect(response.body).toMatchObject({
        statusCode: 400,
        message: 'Request validation failed',
        details: expect.arrayContaining([
          expect.objectContaining({
            field: errorField,
            message: expect.any(String),
          }),
        ]),
      });
      expect(findPurchase).not.toHaveBeenCalled();
      expect(create).not.toHaveBeenCalled();
    },
  );

  it.each([ClaimType.RETURN, ClaimType.WARRANTY])(
    'returns 422 for expired %s without writing',
    async (type) => {
      jest.setSystemTime(new Date('2027-12-02T04:00:00Z'));
      const response = await post()
        .set('Authorization', 'Bearer fictional-token')
        .send({ ...input, type })
        .expect(422);
      expect(response.body.message).toBe(
        'The purchase is outside the eligible period for this claim type',
      );
      expect(create).not.toHaveBeenCalled();
    },
  );

  it.each([ClaimType.RETURN, ClaimType.WARRANTY])(
    'returns 422 for a future purchase under %s',
    async (type) => {
      findPurchase.mockResolvedValue({
        ...purchase,
        purchasedOn: new Date('2026-12-04T00:00:00Z'),
      });
      await post()
        .set('Authorization', 'Bearer fictional-token')
        .send({ ...input, type })
        .expect(422);
      expect(create).not.toHaveBeenCalled();
    },
  );

  it('allows warranty submission after the return window expires', async () => {
    jest.setSystemTime(new Date('2026-12-16T04:00:00Z'));
    await post()
      .set('Authorization', 'Bearer fictional-token')
      .send({ ...input, type: ClaimType.RETURN })
      .expect(422);
    expect(create).not.toHaveBeenCalled();
    await post()
      .set('Authorization', 'Bearer fictional-token')
      .send(input)
      .expect(201);
    expect(create).toHaveBeenCalledTimes(1);
  });

  it.each(['profile', 'purchase', 'write'] as const)(
    'returns a safe 500 for a %s database failure',
    async (stage) => {
      const failure = new Error('Fictional private database details');
      if (stage === 'profile') findStaff.mockRejectedValue(failure);
      else if (stage === 'purchase') findPurchase.mockRejectedValue(failure);
      else create.mockRejectedValue(failure);
      const response = await post()
        .set('Authorization', 'Bearer fictional-token')
        .send(input)
        .expect(500);
      expect(response.body).toEqual({
        statusCode: 500,
        message: 'Internal server error',
      });
      if (stage !== 'write') expect(create).not.toHaveBeenCalled();
      else expect(create).toHaveBeenCalledTimes(1);
    },
  );
});

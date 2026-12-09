import { describe, expect, it, jest } from '@jest/globals';
import { ForbiddenException } from '@nestjs/common';
import type { INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { SupabaseClient } from '@supabase/supabase-js';
import { Test } from '@nestjs/testing';
import { createApp } from '../src/app.js';
import { AppModule } from '../src/app.module.js';
import { StaffAccessService } from '../src/auth/staff-access.service.js';
import { readEnvironment } from '../src/config.js';
import { PrismaService } from '../src/database/prisma.service.js';
import { RETURN_WINDOW_DAYS } from '../src/claims/claim-policy.js';
import { ClaimsService } from '../src/claims/claims.service.js';
import { AttachmentService } from '../src/attachments/attachment.service.js';
import { AttachmentStorageService } from '../src/attachments/attachment-storage.service.js';
import {
  STORAGE_BUCKET,
  STORAGE_CLIENT,
} from '../src/attachments/storage-client.provider.js';
import { ClaimStatus, StaffRole } from '../src/generated/prisma/enums.js';
import { DashboardService } from '../src/dashboard/dashboard.service.js';

describe('Application startup configuration', () => {
  it.each([undefined, 24])(
    'registers the dashboard with SLA input %s and the shared database provider',
    async (hours) => {
      const count = jest
        .fn<(query: unknown) => Promise<number>>()
        .mockResolvedValue(2);
      const module = await Test.createTestingModule({
        imports: [
          AppModule.register(
            'postgresql://127.0.0.1:55433/devicecare_test',
            'https://exampleproject.supabase.co',
            14,
            undefined,
            undefined,
            hours,
          ),
        ],
      })
        .overrideProvider(PrismaService)
        .useValue({ claim: { count } })
        .compile();
      try {
        await module.init();
        const referenceTime = new Date('2026-12-09T12:00:00Z');
        await expect(
          module.get(DashboardService).countOverdueAssessments(
            {
              staffId: 'fictional-staff',
              role: StaffRole.ADMIN,
              storeIds: [],
            },
            referenceTime,
          ),
        ).resolves.toBe(2);
        expect(count).toHaveBeenCalledWith({
          where: {
            AND: [
              {
                status: { in: ['SUBMITTED', 'ASSESSMENT'] },
                createdAt: {
                  lt: new Date(
                    referenceTime.getTime() - (hours ?? 48) * 3_600_000,
                  ),
                },
              },
              {},
            ],
          },
        });
      } finally {
        await module.close();
      }
    },
  );
  it.each(['development', 'production'])(
    'rejects missing DATABASE_URL in %s',
    async (nodeEnv) => {
      const environment = readEnvironment({
        NODE_ENV: nodeEnv,
      });

      await expect(createApp(environment)).rejects.toThrow(
        'Database URL is required to start the application',
      );
    },
  );

  it.each(['development', 'production', 'test'])(
    'rejects missing SUPABASE_URL with a configured database in %s',
    async (nodeEnv) => {
      const environment = readEnvironment({
        NODE_ENV: nodeEnv,
        DATABASE_URL: 'postgresql://127.0.0.1:55433/devicecare_test',
      });

      await expect(createApp(environment)).rejects.toThrow(
        'Supabase URL is required to start the application',
      );
    },
  );

  it('wires StaffAccessService to the shared Prisma provider', async () => {
    const findUnique = jest
      .fn<(query: unknown) => Promise<null>>()
      .mockResolvedValue(null);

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
      .useValue({ staffProfile: { findUnique } })
      .compile();

    try {
      await module.init();

      const service = module.get(StaffAccessService);

      await expect(
        service.resolve('11111111-1111-4111-8111-111111111111'),
      ).rejects.toThrow(ForbiddenException);

      expect(findUnique).toHaveBeenCalledTimes(1);
    } finally {
      await module.close();
    }
  });

  it('registers AttachmentService and injects the shared Prisma provider through AppModule', async () => {
    const claim = {
      id: '11111111-1111-4111-8111-111111111111',
      status: ClaimStatus.SUBMITTED,
    };
    const findFirst = jest
      .fn<(query: unknown) => Promise<typeof claim>>()
      .mockResolvedValue(claim);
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
      .useValue({ claim: { findFirst } })
      .compile();
    try {
      await module.init();
      const service = module.get(AttachmentService);
      expect(service).toBeInstanceOf(AttachmentService);
      await expect(
        service.findClaimForUpload(claim.id, {
          staffId: '22222222-2222-4222-8222-222222222222',
          role: StaffRole.ADMIN,
          storeIds: [],
        }),
      ).resolves.toEqual(claim);
      expect(findFirst).toHaveBeenCalledWith({
        where: { AND: [{ id: claim.id }, {}] },
        select: { id: true, status: true },
      });
      expect(findFirst).toHaveBeenCalledTimes(1);
    } finally {
      await module.close();
    }
  });

  it.each([
    { configured: false, secretKey: undefined },
    {
      configured: true,
      secretKey: ['sb', 'secret', 'fictional-test-only'].join('_'),
    },
  ])(
    'wires Storage configured=$configured without a live connection',
    async ({ configured, secretKey }) => {
      const fetchMock = jest.spyOn(globalThis, 'fetch').mockResolvedValue(
        new Response('[]', {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      );
      let module:
        | Awaited<
            ReturnType<ReturnType<typeof Test.createTestingModule>['compile']>
          >
        | undefined;
      try {
        module = await Test.createTestingModule({
          imports: [
            AppModule.register(
              'postgresql://127.0.0.1:55433/devicecare_test',
              'https://exampleproject.supabase.co',
              14,
              secretKey,
            ),
          ],
        })
          .overrideProvider(PrismaService)
          .useValue({})
          .compile();
        await module.init();
        const client = module.get<SupabaseClient | null>(STORAGE_CLIENT);
        const storage = module.get(AttachmentStorageService);
        expect(storage).toBeInstanceOf(AttachmentStorageService);
        expect(fetchMock).not.toHaveBeenCalled();
        if (!configured) {
          expect(client).toBeNull();
          await expect(
            storage.upload(
              'fictional-photos',
              'claims/fictional.png',
              new Uint8Array([1, 2, 3]),
              'image/png',
            ),
          ).rejects.toMatchObject({
            status: 503,
            message: 'Photo storage is not configured',
          });
          expect(fetchMock).not.toHaveBeenCalled();
        } else {
          expect(client).not.toBeNull();
          const result = await client!.storage.from('fictional-photos').list();
          expect(result.error).toBeNull();
          expect(fetchMock).toHaveBeenCalledTimes(1);
          const [url, options] = fetchMock.mock.calls[0]!;
          expect(String(url)).toBe(
            'https://exampleproject.supabase.co/storage/v1/object/list/fictional-photos',
          );
          expect(new Headers(options?.headers).get('apikey')).toBe(secretKey);
          fetchMock.mockResolvedValueOnce(
            new Response(
              JSON.stringify({
                Id: 'fictional-object',
                Key: 'fictional-photos/claims/fictional.png',
              }),
              { status: 200, headers: { 'Content-Type': 'application/json' } },
            ),
          );
          await expect(
            storage.upload(
              'fictional-photos',
              'claims/fictional.png',
              new Uint8Array([1, 2, 3]),
              'image/png',
            ),
          ).resolves.toBeUndefined();
          expect(fetchMock).toHaveBeenCalledTimes(2);
          const [uploadUrl, uploadOptions] = fetchMock.mock.calls[1]!;
          expect(String(uploadUrl)).toBe(
            'https://exampleproject.supabase.co/storage/v1/object/fictional-photos/claims/fictional.png',
          );
          expect(new Headers(uploadOptions?.headers).get('apikey')).toBe(
            secretKey,
          );
          expect(new Headers(uploadOptions?.headers).get('x-upsert')).toBe(
            'false',
          );
        }
      } finally {
        await module?.close();
        fetchMock.mockRestore();
      }
    },
  );

  it.each([
    {
      bucket: undefined,
      expected: 'devicecare-claim-photos',
      hours: undefined,
    },
    {
      bucket: 'fictional-custom-photos',
      expected: 'fictional-custom-photos',
      hours: '24',
    },
  ])(
    'passes the validated Storage key and bucket $expected from createApp',
    async ({ bucket, expected, hours }) => {
      const environment = readEnvironment({
        NODE_ENV: 'test',
        DATABASE_URL: 'postgresql://127.0.0.1:55433/devicecare_test',
        SUPABASE_URL: 'https://exampleproject.supabase.co',
        SUPABASE_STORAGE_SECRET_KEY: [
          'sb',
          'secret',
          'fictional-test-only',
        ].join('_'),
        SUPABASE_STORAGE_BUCKET: bucket,
        ASSESSMENT_SLA_HOURS: hours,
      });
      const app = {
        setGlobalPrefix: jest.fn(),
        enableCors: jest.fn(),
        enableShutdownHooks: jest.fn(),
      } as unknown as INestApplication;
      const create = jest.spyOn(NestFactory, 'create').mockResolvedValue(app);
      const register = jest.spyOn(AppModule, 'register');
      try {
        await expect(createApp(environment)).resolves.toBe(app);
        expect(register).toHaveBeenCalledWith(
          'postgresql://127.0.0.1:55433/devicecare_test',
          'https://exampleproject.supabase.co',
          environment.RETURN_WINDOW_DAYS,
          environment.SUPABASE_STORAGE_SECRET_KEY,
          expected,
          environment.ASSESSMENT_SLA_HOURS,
        );
      } finally {
        register.mockRestore();
        create.mockRestore();
      }
    },
  );

  it.each([
    { bucket: undefined, expected: 'devicecare-claim-photos' },
    { bucket: 'fictional-custom-photos', expected: 'fictional-custom-photos' },
  ])(
    'registers the injectable bucket as $expected',
    async ({ bucket, expected }) => {
      const module = await Test.createTestingModule({
        imports: [
          AppModule.register(
            'postgresql://127.0.0.1:55433/devicecare_test',
            'https://exampleproject.supabase.co',
            14,
            undefined,
            bucket,
          ),
        ],
      })
        .overrideProvider(PrismaService)
        .useValue({})
        .compile();
      try {
        await module.init();
        expect(module.get(STORAGE_BUCKET)).toBe(expected);
      } finally {
        await module.close();
      }
    },
  );

  it.each([14, 30])(
    'registers the claims service with the validated %s-day setting',
    async (days) => {
      const environment = readEnvironment({
        DATABASE_URL: 'postgresql://127.0.0.1:55433/devicecare_test',
        SUPABASE_URL: 'https://exampleproject.supabase.co',
        RETURN_WINDOW_DAYS: String(days),
      });
      const module = await Test.createTestingModule({
        imports: [
          AppModule.register(
            environment.DATABASE_URL!,
            environment.SUPABASE_URL!,
            environment.RETURN_WINDOW_DAYS,
          ),
        ],
      })
        .overrideProvider(PrismaService)
        .useValue({})
        .compile();

      try {
        await module.init();
        expect(module.get(ClaimsService)).toBeInstanceOf(ClaimsService);
        expect(module.get(RETURN_WINDOW_DAYS)).toBe(days);
      } finally {
        await module.close();
      }
    },
  );
});

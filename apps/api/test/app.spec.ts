import { describe, expect, it, jest } from '@jest/globals';
import { ForbiddenException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { createApp } from '../src/app.js';
import { AppModule } from '../src/app.module.js';
import { StaffAccessService } from '../src/auth/staff-access.service.js';
import { readEnvironment } from '../src/config.js';
import { PrismaService } from '../src/database/prisma.service.js';
import { RETURN_WINDOW_DAYS } from '../src/claims/claim-policy.js';
import { ClaimsService } from '../src/claims/claims.service.js';

describe('Application startup configuration', () => {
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

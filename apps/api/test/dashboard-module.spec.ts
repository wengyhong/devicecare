import 'reflect-metadata';
import { describe, expect, it, jest } from '@jest/globals';
import { Test } from '@nestjs/testing';
import { DashboardModule } from '../src/dashboard/dashboard.module.js';
import { DashboardService } from '../src/dashboard/dashboard.service.js';
import { DatabaseModule } from '../src/database/database.module.js';
import { PrismaService } from '../src/database/prisma.service.js';
import { StaffRole } from '../src/generated/prisma/enums.js';
import { StaffAuthGuard } from '../src/auth/staff-auth.guard.js';

describe('Dashboard module dependency injection', () => {
  it.each([24, 72])(
    'injects the configured %s-hour SLA and shared database provider',
    async (hours) => {
      const count = jest
        .fn<(query: unknown) => Promise<number>>()
        .mockResolvedValue(3);
      const module = await Test.createTestingModule({
        imports: [
          DatabaseModule.register(
            'postgresql://127.0.0.1:55433/devicecare_test',
          ),
          DashboardModule.register(hours),
        ],
      })
        .overrideGuard(StaffAuthGuard)
        .useValue({ canActivate: () => true })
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
        ).resolves.toBe(3);
        expect(count).toHaveBeenCalledWith({
          where: {
            AND: [
              {
                status: { in: ['SUBMITTED', 'ASSESSMENT'] },
                createdAt: {
                  lt: new Date(referenceTime.getTime() - hours * 3_600_000),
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
});

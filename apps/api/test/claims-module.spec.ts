import 'reflect-metadata';
import { describe, expect, it, jest } from '@jest/globals';
import { Test } from '@nestjs/testing';
import { ClaimsModule } from '../src/claims/claims.module.js';
import { RETURN_WINDOW_DAYS } from '../src/claims/claim-policy.js';
import { ClaimsService } from '../src/claims/claims.service.js';
import { DatabaseModule } from '../src/database/database.module.js';
import { PrismaService } from '../src/database/prisma.service.js';
import { StaffRole } from '../src/generated/prisma/enums.js';
import { StaffAuthGuard } from '../src/auth/staff-auth.guard.js';

describe('ClaimsModule policy registration', () => {
  it.each([14, 30])(
    'constructs ClaimsService with a %s-day policy and the shared database provider',
    async (returnWindowDays) => {
      const purchase = {
        id: '11111111-1111-4111-8111-111111111111',
        storeId: '22222222-2222-4222-8222-222222222222',
        purchasedOn: new Date('2026-12-01T00:00:00.000Z'),
        warrantyMonths: 12,
      };
      const findFirst = jest
        .fn<(query: unknown) => Promise<typeof purchase>>()
        .mockResolvedValue(purchase);
      const claimsModule = ClaimsModule.register(returnWindowDays);
      const module = await Test.createTestingModule({
        imports: [
          DatabaseModule.register(
            'postgresql://127.0.0.1:55433/devicecare_test',
          ),
          claimsModule,
        ],
      })
        .overrideGuard(StaffAuthGuard)
        .useValue({ canActivate: () => true })
        .overrideProvider(PrismaService)
        .useValue({ purchaseRecord: { findFirst } })
        .compile();

      try {
        await module.init();
        const claims = module.select(claimsModule);
        expect(claims.get(RETURN_WINDOW_DAYS, { strict: true })).toBe(
          returnWindowDays,
        );
        const service = claims.get(ClaimsService, { strict: true });
        expect(service).toBeInstanceOf(ClaimsService);
        expect(findFirst).not.toHaveBeenCalled();

        await expect(
          service.findPurchaseForSubmission(purchase.id, {
            staffId: '33333333-3333-4333-8333-333333333333',
            role: StaffRole.STORE_STAFF,
            storeIds: [purchase.storeId],
          }),
        ).resolves.toBe(purchase);
        expect(findFirst).toHaveBeenCalledWith({
          where: { id: purchase.id, storeId: { in: [purchase.storeId] } },
          select: {
            id: true,
            storeId: true,
            purchasedOn: true,
            warrantyMonths: true,
          },
        });
      } finally {
        await module.close();
      }
    },
  );
});

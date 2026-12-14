import 'reflect-metadata';
import { describe, expect, it, jest } from '@jest/globals';
import { AutomationAdminService } from '../src/automation/automation-admin.service.js';
import type { PrismaService } from '../src/database/prisma.service.js';
import { StaffRole } from '../src/generated/prisma/enums.js';

describe('Manual retry service permission boundary', () => {
  it.each([
    StaffRole.STORE_STAFF,
    StaffRole.WAREHOUSE_STAFF,
    StaffRole.SUPPORT_STAFF,
  ])('denies %s before starting a transaction', async (role) => {
    const transaction = jest.fn();
    const service = new AutomationAdminService({
      $transaction: transaction,
    } as unknown as PrismaService);
    await expect(
      service.retryEvent(
        'fictional-event',
        { expectedAttemptCount: 5 },
        { staffId: 'fictional-staff', role, storeIds: [] },
      ),
    ).rejects.toMatchObject({ status: 403 });
    expect(transaction).not.toHaveBeenCalled();
  });
});

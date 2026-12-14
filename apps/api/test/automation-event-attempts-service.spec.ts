import 'reflect-metadata';
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { AutomationAdminService } from '../src/automation/automation-admin.service.js';
import type { StaffAccess } from '../src/auth/staff-access.service.js';
import type { PrismaService } from '../src/database/prisma.service.js';
import { StaffRole } from '../src/generated/prisma/enums.js';

describe('Admin event delivery attempts', () => {
  const admin: StaffAccess = {
    staffId: 'fictional-admin',
    role: StaffRole.ADMIN,
    storeIds: [],
  };
  const eventId = '11111111-1111-4111-8111-111111111111';
  const event = { id: eventId, attemptCount: 0, attempts: [] };
  const findUnique =
    jest.fn<(query: unknown) => Promise<typeof event | null>>();
  const tx = { outboxEvent: { findUnique } };
  const transaction =
    jest.fn<
      (
        callback: (client: typeof tx) => Promise<unknown>,
        options: unknown,
      ) => Promise<unknown>
    >();
  const service = new AutomationAdminService({
    $transaction: transaction,
  } as unknown as PrismaService);

  beforeEach(() => {
    findUnique.mockReset().mockResolvedValue(event);
    transaction.mockReset().mockImplementation((callback) => callback(tx));
  });

  it('returns an existing event with no attempts', async () => {
    await expect(service.findEventAttempts(eventId, admin)).resolves.toEqual({
      eventId,
      total: 0,
      items: [],
    });
  });

  it.each([
    StaffRole.STORE_STAFF,
    StaffRole.WAREHOUSE_STAFF,
    StaffRole.SUPPORT_STAFF,
  ])(
    'denies %s before database access, even for a missing event',
    async (role) => {
      await expect(
        service.findEventAttempts(eventId, { ...admin, role }),
      ).rejects.toMatchObject({ status: 403 });
      expect(transaction).not.toHaveBeenCalled();
      expect(findUnique).not.toHaveBeenCalled();
    },
  );

  it('reports a missing event as 404', async () => {
    findUnique.mockResolvedValue(null);
    await expect(
      service.findEventAttempts(eventId, admin),
    ).rejects.toMatchObject({
      status: 404,
      message: 'Automation event not found',
    });
  });

  it.each(['query', 'transaction'])('propagates %s failure', async (stage) => {
    const failure = new Error('Fictional database failure');
    if (stage === 'query') findUnique.mockRejectedValue(failure);
    else transaction.mockRejectedValue(failure);
    await expect(service.findEventAttempts(eventId, admin)).rejects.toBe(
      failure,
    );
  });
});

import 'reflect-metadata';
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { AttachmentService } from '../src/attachments/attachment.service.js';
import { AttachmentStorageService } from '../src/attachments/attachment-storage.service.js';
import type { StaffAccess } from '../src/auth/staff-access.service.js';
import type { PrismaService } from '../src/database/prisma.service.js';
import type { Prisma } from '../src/generated/prisma/client.js';
import { ClaimStatus, StaffRole } from '../src/generated/prisma/enums.js';

describe('Claim lock for attachment finalisation', () => {
  const claim = {
    id: '11111111-1111-4111-8111-111111111111',
    status: ClaimStatus.SUBMITTED as ClaimStatus,
  };
  const staff: StaffAccess = {
    staffId: '22222222-2222-4222-8222-222222222222',
    role: StaffRole.STORE_STAFF,
    storeIds: ['33333333-3333-4333-8333-333333333333'],
  };
  const findFirst = jest.fn<(query: unknown) => Promise<typeof claim | null>>();
  const queryRaw =
    jest.fn<
      (query: TemplateStringsArray, ...values: unknown[]) => Promise<unknown[]>
    >();
  const defaultFind = jest.fn();
  const tx = {
    claim: { findFirst },
    $queryRaw: queryRaw,
  } as unknown as Prisma.TransactionClient;
  const prisma = {
    claim: { findFirst: defaultFind },
  } as unknown as PrismaService;
  const service = new AttachmentService(
    prisma,
    'fictional-photos',
    new AttachmentStorageService(null),
  );
  beforeEach(() => {
    findFirst.mockReset().mockResolvedValue(claim);
    queryRaw.mockReset().mockResolvedValue([{ id: claim.id }]);
    defaultFind.mockReset();
  });

  it('authorises, locks the correctly named table with a bound UUID, and rechecks using the transaction', async () => {
    await expect(service.lockClaimForUpload(claim.id, staff, tx)).resolves.toBe(
      claim,
    );
    expect(findFirst).toHaveBeenCalledTimes(2);
    expect(findFirst).toHaveBeenNthCalledWith(1, {
      where: {
        AND: [
          { id: claim.id },
          { purchaseRecord: { storeId: { in: staff.storeIds } } },
        ],
      },
      select: { id: true, status: true },
    });
    expect(findFirst.mock.calls[1]).toEqual(findFirst.mock.calls[0]);
    expect(queryRaw).toHaveBeenCalledTimes(1);
    const [parts, ...parameters] = queryRaw.mock.calls[0]!;
    expect(parts.join('?').replace(/\s+/g, ' ').trim()).toBe(
      'SELECT "id" FROM "Claim" WHERE "id" = ?::uuid FOR UPDATE',
    );
    expect(parameters).toEqual([claim.id]);
    expect(findFirst.mock.invocationCallOrder[0]).toBeLessThan(
      queryRaw.mock.invocationCallOrder[0]!,
    );
    expect(queryRaw.mock.invocationCallOrder[0]).toBeLessThan(
      findFirst.mock.invocationCallOrder[1]!,
    );
    expect(defaultFind).not.toHaveBeenCalled();
  });

  it('denies support staff without reading or locking', async () => {
    await expect(
      service.lockClaimForUpload(
        claim.id,
        { ...staff, role: StaffRole.SUPPORT_STAFF },
        tx,
      ),
    ).rejects.toMatchObject({ status: 403 });
    expect(findFirst).not.toHaveBeenCalled();
    expect(queryRaw).not.toHaveBeenCalled();
  });
  it.each([
    { result: null, status: 404 },
    { result: { ...claim, status: ClaimStatus.RESOLVED }, status: 409 },
  ])(
    'rejects an initially invalid target with $status before locking',
    async ({ result, status }) => {
      findFirst.mockResolvedValueOnce(result);
      await expect(
        service.lockClaimForUpload(claim.id, staff, tx),
      ).rejects.toMatchObject({ status });
      expect(queryRaw).not.toHaveBeenCalled();
    },
  );
  it.each([
    { result: null, status: 404 },
    { result: { ...claim, status: ClaimStatus.RESOLVED }, status: 409 },
  ])(
    'rejects a changed target with $status after waiting for the lock',
    async ({ result, status }) => {
      findFirst.mockResolvedValueOnce(claim).mockResolvedValueOnce(result);
      await expect(
        service.lockClaimForUpload(claim.id, staff, tx),
      ).rejects.toMatchObject({ status });
      expect(queryRaw).toHaveBeenCalledTimes(1);
      expect(findFirst).toHaveBeenCalledTimes(2);
    },
  );
  it('propagates lock failures without performing the final read', async () => {
    const failure = new Error('Fictional lock failure');
    queryRaw.mockRejectedValue(failure);
    await expect(service.lockClaimForUpload(claim.id, staff, tx)).rejects.toBe(
      failure,
    );
    expect(findFirst).toHaveBeenCalledTimes(1);
  });
  it('propagates a final read failure without falling back to the default client', async () => {
    const failure = new Error('Fictional final read failure');
    findFirst.mockResolvedValueOnce(claim).mockRejectedValueOnce(failure);
    await expect(service.lockClaimForUpload(claim.id, staff, tx)).rejects.toBe(
      failure,
    );
    expect(defaultFind).not.toHaveBeenCalled();
  });
});

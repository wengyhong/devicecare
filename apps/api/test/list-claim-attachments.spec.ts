import 'reflect-metadata';
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { AttachmentService } from '../src/attachments/attachment.service.js';
import { AttachmentStorageService } from '../src/attachments/attachment-storage.service.js';
import type { PrismaService } from '../src/database/prisma.service.js';
import { StaffRole } from '../src/generated/prisma/enums.js';

describe('Attachment listing failure handling', () => {
  const findClaim =
    jest.fn<(query: unknown) => Promise<{ id: string } | null>>();
  const findMany = jest.fn<(query: unknown) => Promise<never[]>>();
  const service = new AttachmentService(
    {
      claim: { findFirst: findClaim },
      attachment: { findMany },
    } as unknown as PrismaService,
    'fictional-photos',
    new AttachmentStorageService(null),
  );
  const staff = {
    staffId: 'fictional-staff',
    role: StaffRole.ADMIN,
    storeIds: [],
  };

  beforeEach(() => {
    findClaim.mockReset().mockResolvedValue({ id: 'fictional-claim' });
    findMany.mockReset().mockResolvedValue([]);
  });

  it('does not query attachment metadata when the claim is unavailable', async () => {
    findClaim.mockResolvedValue(null);
    await expect(
      service.listClaimAttachments('fictional-claim', staff),
    ).rejects.toMatchObject({ status: 404, message: 'Claim not found' });
    expect(findMany).not.toHaveBeenCalled();
  });

  it('does not query either table for an unknown role', async () => {
    await expect(
      service.listClaimAttachments('fictional-claim', {
        ...staff,
        role: 'UNKNOWN' as StaffRole,
      }),
    ).rejects.toMatchObject({ status: 403 });
    expect(findClaim).not.toHaveBeenCalled();
    expect(findMany).not.toHaveBeenCalled();
  });

  it('preserves claim lookup failures without querying attachments', async () => {
    const failure = new Error('Fictional database lookup failure');
    findClaim.mockRejectedValue(failure);
    await expect(
      service.listClaimAttachments('fictional-claim', staff),
    ).rejects.toBe(failure);
    expect(findMany).not.toHaveBeenCalled();
  });

  it('preserves attachment listing failures', async () => {
    const failure = new Error('Fictional database listing failure');
    findMany.mockRejectedValue(failure);
    await expect(
      service.listClaimAttachments('fictional-claim', staff),
    ).rejects.toBe(failure);
  });
});

import 'reflect-metadata';
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { StaffAccess } from '../src/auth/staff-access.service.js';
import { AttachmentService } from '../src/attachments/attachment.service.js';
import { AttachmentStorageService } from '../src/attachments/attachment-storage.service.js';
import type { PrismaService } from '../src/database/prisma.service.js';
import { StaffRole } from '../src/generated/prisma/enums.js';

describe('Attachment read failure handling', () => {
  const findFirst = jest.fn<(input: unknown) => Promise<null>>();
  const service = new AttachmentService(
    { attachment: { findFirst } } as unknown as PrismaService,
    'fictional-photos',
    new AttachmentStorageService(null),
  );
  const staff: StaffAccess = {
    staffId: 'fictional-staff',
    role: StaffRole.ADMIN,
    storeIds: [],
  };

  beforeEach(() => {
    findFirst.mockReset().mockResolvedValue(null);
  });

  it('rejects an unknown role before querying the database', async () => {
    await expect(
      service.findAttachmentForRead('fictional-claim', 'fictional-attachment', {
        ...staff,
        role: 'UNKNOWN' as StaffRole,
      }),
    ).rejects.toMatchObject({ status: 403 });
    expect(findFirst).not.toHaveBeenCalled();
  });

  it('preserves database errors rather than reporting them as missing attachments', async () => {
    const failure = new Error('Fictional database failure');
    findFirst.mockRejectedValue(failure);
    await expect(
      service.findAttachmentForRead(
        'fictional-claim',
        'fictional-attachment',
        staff,
      ),
    ).rejects.toBe(failure);
    expect(findFirst).toHaveBeenCalledTimes(1);
  });
});

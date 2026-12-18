import 'reflect-metadata';
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { ForbiddenException, NotFoundException } from '@nestjs/common';
import type { StaffAccess } from '../src/auth/staff-access.service.js';
import type { ReplyDraftContextService } from '../src/ai/reply-draft-context.service.js';
import type {
  ReplyDraftContext,
  ReplyDraftGenerator,
} from '../src/ai/reply-draft-generator.js';
import { ReplyDraftService } from '../src/ai/reply-draft.service.js';
import type { PrismaService } from '../src/database/prisma.service.js';
import {
  ClaimStatus,
  ClaimType,
  StaffRole,
} from '../src/generated/prisma/enums.js';

describe('Reply-draft preparation', () => {
  const staff: StaffAccess = {
    staffId: 'fictional-support',
    role: StaffRole.SUPPORT_STAFF,
    storeIds: ['fictional-store'],
  };
  const context: ReplyDraftContext = {
    id: '11111111-1111-4111-8111-111111111111',
    version: 3,
    type: ClaimType.WARRANTY,
    status: ClaimStatus.SUBMITTED,
    assessment: null,
    decision: null,
    history: [],
  };
  const content = {
    subject: 'Claim update',
    body: 'Your claim is awaiting assessment.',
    references: [{ source: 'claim' as const, field: 'status' as const }],
  };
  const findContext = jest.fn<ReplyDraftContextService['findContext']>();
  const generate = jest.fn<ReplyDraftGenerator['generate']>();
  const transaction = jest.fn();
  const service = new ReplyDraftService(
    { findContext } as unknown as ReplyDraftContextService,
    { generate },
    { mode: 'mock' },
    { $transaction: transaction } as unknown as PrismaService,
  );

  beforeEach(() => {
    findContext.mockReset().mockResolvedValue(context);
    generate.mockReset().mockResolvedValue(content);
    transaction.mockReset();
  });

  it('waits for the scoped lookup before generating from the returned context', async () => {
    let release!: (value: ReplyDraftContext) => void;
    findContext.mockReturnValueOnce(
      new Promise((resolve) => {
        release = resolve;
      }),
    );
    const pending = service.prepare(context.id, staff);
    expect(findContext).toHaveBeenCalledWith(context.id, staff);
    expect(generate).not.toHaveBeenCalled();
    release(context);
    await expect(pending).resolves.toEqual({ context, content });
    expect(generate).toHaveBeenCalledTimes(1);
    expect(generate).toHaveBeenCalledWith(context);
  });

  it.each([new ForbiddenException(), new NotFoundException('Claim not found')])(
    'does not generate after a scoped lookup failure (%s)',
    async (failure) => {
      findContext.mockRejectedValue(failure);
      await expect(service.prepare(context.id, staff)).rejects.toBe(failure);
      expect(generate).not.toHaveBeenCalled();
    },
  );

  it('trims generated content before returning the prepared result', async () => {
    generate.mockResolvedValue({
      ...content,
      subject: ' Claim update ',
      body: ' Your claim is awaiting assessment. ',
    });
    await expect(service.prepare(context.id, staff)).resolves.toEqual({
      context,
      content,
    });
  });

  it('rejects schema-invalid generated content', async () => {
    generate.mockResolvedValue({ ...content, subject: ' ' });
    await expect(service.prepare(context.id, staff)).rejects.toMatchObject({
      name: 'ZodError',
    });
  });

  it('rejects a structurally valid reference to a missing fact', async () => {
    generate.mockResolvedValue({
      ...content,
      references: [{ source: 'claim', field: 'assessment.findings' }],
    });
    await expect(service.prepare(context.id, staff)).rejects.toMatchObject({
      status: 502,
      message: 'Generated reply contains an unavailable reference',
    });
  });

  it('rejects history references outside the authorised context', async () => {
    generate.mockResolvedValue({
      ...content,
      references: [
        {
          source: 'history',
          historyId: '22222222-2222-4222-8222-222222222222',
        },
      ],
    });
    await expect(service.prepare(context.id, staff)).rejects.toMatchObject({
      status: 502,
    });
  });

  it('propagates generation failures without returning partial content', async () => {
    const failure = new Error('Fictional provider failure');
    generate.mockRejectedValue(failure);
    await expect(service.prepare(context.id, staff)).rejects.toBe(failure);
    expect(generate).toHaveBeenCalledTimes(1);
  });

  it('does not open a transaction while generation is pending or after generation fails', async () => {
    let reject!: (error: Error) => void;
    generate.mockReturnValueOnce(
      new Promise((_resolve, rejectPromise) => {
        reject = rejectPromise;
      }),
    );
    const pending = service.preview(context.id, staff);
    const failure = new Error('Fictional generation failure');
    const assertion = expect(pending).rejects.toBe(failure);
    await Promise.resolve();
    expect(generate).toHaveBeenCalledTimes(1);
    expect(transaction).not.toHaveBeenCalled();
    reject(failure);
    await assertion;
    expect(transaction).not.toHaveBeenCalled();
  });
});

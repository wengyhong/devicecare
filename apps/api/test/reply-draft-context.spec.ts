import 'reflect-metadata';
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { StaffAccess } from '../src/auth/staff-access.service.js';
import type { PrismaService } from '../src/database/prisma.service.js';
import type { Prisma } from '../src/generated/prisma/client.js';
import {
  ClaimHistoryAction,
  ClaimStatus,
  ClaimType,
  StaffRole,
} from '../src/generated/prisma/enums.js';
import { ReplyDraftContextService } from '../src/ai/reply-draft-context.service.js';

describe('Reply-draft completion context', () => {
  const staff: StaffAccess = {
    staffId: 'fictional-support',
    role: StaffRole.SUPPORT_STAFF,
    storeIds: ['fictional-store'],
  };
  const event = {
    id: '11111111-1111-4111-8111-111111111111',
    claimVersion: 6,
    action: ClaimHistoryAction.ACTION_COMPLETED as ClaimHistoryAction,
    fromStatus: ClaimStatus.ACTION_IN_PROGRESS,
    toStatus: ClaimStatus.RESOLVED,
    createdAt: new Date('2026-12-21T08:00:00.000Z'),
  };
  const record = {
    id: '22222222-2222-4222-8222-222222222222',
    version: 6,
    type: ClaimType.WARRANTY,
    status: ClaimStatus.RESOLVED,
    assessment: null,
    decision: null,
    history: [{ ...event, changes: null as Prisma.JsonValue }],
  };
  const findFirst =
    jest.fn<(input: unknown) => Promise<typeof record | null>>();
  const service = new ReplyDraftContextService({
    claim: { findFirst },
  } as unknown as PrismaService);

  beforeEach(() => {
    findFirst.mockReset().mockResolvedValue(structuredClone(record));
  });

  it('returns trimmed completion facts and excludes unrelated raw changes without mutating the record', async () => {
    const stored = {
      ...record,
      history: [
        {
          ...event,
          changes: {
            completionDetails:
              ' Charging port replaced and power-on verified. ',
            privateFixture: 'Unrelated internal information',
          },
        },
      ],
    };
    const before = structuredClone(stored);
    findFirst.mockResolvedValue(stored);

    const result = await service.findContext(record.id, staff);

    expect(result).toEqual({
      ...record,
      history: [
        {
          ...event,
          completionDetails: 'Charging port replaced and power-on verified.',
        },
      ],
    });
    expect(JSON.stringify(result)).not.toContain('privateFixture');
    expect(stored).toEqual(before);
  });

  it('preserves the maximum 4000-character completion note', async () => {
    const details = 'a'.repeat(4000);
    findFirst.mockResolvedValue({
      ...record,
      history: [{ ...event, changes: { completionDetails: details } }],
    });
    const result = await service.findContext(record.id, staff);
    expect(result.history[0].completionDetails).toBe(details);
  });

  it.each([
    null,
    {},
    [],
    'Fictional unstructured note',
    { completionDetails: null },
    { completionDetails: 42 },
    { completionDetails: [] },
    { completionDetails: '' },
    { completionDetails: ' \n\t ' },
    { completionDetails: 'a'.repeat(4001) },
  ] satisfies Prisma.JsonValue[])(
    'returns null for missing or invalid completion data (%#)',
    async (changes) => {
      findFirst.mockResolvedValue({
        ...record,
        history: [{ ...event, changes }],
      });
      await expect(
        service.findContext(record.id, staff),
      ).resolves.toMatchObject({
        history: [{ completionDetails: null }],
      });
    },
  );

  it.each(
    Object.values(ClaimHistoryAction).filter(
      (action) => action !== ClaimHistoryAction.ACTION_COMPLETED,
    ),
  )('does not interpret completion-like data on %s events', async (action) => {
    findFirst.mockResolvedValue({
      ...record,
      history: [
        {
          ...event,
          action,
          changes: { completionDetails: 'Not a completion event.' },
        },
      ],
    });
    const result = await service.findContext(record.id, staff);
    expect(result.history[0]).toEqual({
      ...event,
      action,
      completionDetails: null,
    });
  });

  it('preserves history order and supports a claim with no history', async () => {
    findFirst.mockResolvedValueOnce({ ...record, history: [] });
    await expect(service.findContext(record.id, staff)).resolves.toMatchObject({
      history: [],
    });
    findFirst.mockResolvedValueOnce({
      ...record,
      history: [
        { ...event, changes: { completionDetails: 'Repair completed.' } },
        {
          ...event,
          id: 'older-event',
          claimVersion: 5,
          action: ClaimHistoryAction.DECISION_RECORDED,
          changes: {},
        },
      ],
    });
    const result = await service.findContext(record.id, staff);
    expect(result.history.map((entry) => entry.id)).toEqual([
      event.id,
      'older-event',
    ]);
    expect(result.history.map((entry) => entry.completionDetails)).toEqual([
      'Repair completed.',
      null,
    ]);
  });

  it('keeps the claim ID, Support store scope, and latest-20 history limit in the lookup', async () => {
    await service.findContext(record.id, staff);
    expect(findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          AND: [
            { purchaseRecord: { storeId: { in: staff.storeIds } } },
            { id: record.id },
          ],
        },
        select: expect.objectContaining({
          history: expect.objectContaining({
            orderBy: { claimVersion: 'desc' },
            take: 20,
          }),
        }),
      }),
    );
  });

  it.each([StaffRole.STORE_STAFF, StaffRole.WAREHOUSE_STAFF])(
    'denies %s before reading history',
    async (role) => {
      await expect(
        service.findContext(record.id, { ...staff, role }),
      ).rejects.toMatchObject({ status: 403 });
      expect(findFirst).not.toHaveBeenCalled();
    },
  );

  it('preserves the scoped 404 for missing or inaccessible claims', async () => {
    findFirst.mockResolvedValue(null);
    await expect(service.findContext(record.id, staff)).rejects.toMatchObject({
      status: 404,
      message: 'Claim not found',
    });
  });

  it('propagates database failures instead of presenting an empty context', async () => {
    const failure = new Error('Fictional database failure');
    findFirst.mockRejectedValue(failure);
    await expect(service.findContext(record.id, staff)).rejects.toBe(failure);
  });
});

import 'reflect-metadata';
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { NotificationPreviewService } from '../src/automation/notification-preview.service.js';
import type { PrismaService } from '../src/database/prisma.service.js';
import type { Prisma } from '../src/generated/prisma/client.js';
import type { DeliveryConfirmation } from '../src/automation/delivery-confirmation.schema.js';

describe('Stored submission event reader', () => {
  const row = {
    id: '11111111-1111-4111-8111-111111111111',
    claimId: '22222222-2222-4222-8222-222222222222',
    eventType: 'claim.submitted',
    schemaVersion: 1,
    payload: { storeId: '33333333-3333-4333-8333-333333333333' },
    occurredAt: new Date('2026-12-10T04:00:00.123Z'),
  };
  const findUnique = jest.fn<(query: unknown) => Promise<unknown>>();
  const overdueRow = {
    ...row,
    eventType: 'assessment.overdue',
    payload: { ...row.payload, deadlineAt: '2026-12-10T04:00:00.000Z' },
  };
  const transactionFind = jest.fn<(query: unknown) => Promise<unknown>>();
  const service = new NotificationPreviewService({
    outboxEvent: { findUnique },
  } as unknown as PrismaService);
  const tx = {
    outboxEvent: { findUnique: transactionFind },
  } as unknown as Prisma.TransactionClient;

  beforeEach(() => {
    findUnique.mockReset().mockResolvedValue(row);
    transactionFind.mockReset().mockResolvedValue(row);
  });

  it('reconstructs the event using row identity, stored payload, and an ISO timestamp', async () => {
    await expect(service.findSubmissionEvent(row.id)).resolves.toEqual({
      eventId: row.id,
      type: 'claim.submitted',
      schemaVersion: 1,
      occurredAt: '2026-12-10T04:00:00.123Z',
      data: { claimId: row.claimId, storeId: row.payload.storeId },
    });
  });

  it('reports a missing event as 404', async () => {
    findUnique.mockResolvedValue(null);
    await expect(service.findSubmissionEvent(row.id)).rejects.toMatchObject({
      status: 404,
      message: 'Automation event not found',
    });
  });

  it.each([
    { ...row, payload: {} },
    { ...row, payload: null },
    { ...row, payload: [] },
    { ...row, payload: { storeId: 'invalid' } },
    {
      ...row,
      payload: {
        ...row.payload,
        claimId: '44444444-4444-4444-8444-444444444444',
      },
    },
    { ...row, payload: { ...row.payload, notes: 'Private untrusted notes' } },
    { ...row, eventType: 'claim.unknown' },
    { ...row, schemaVersion: 2 },
    { ...row, id: 'invalid' },
    { ...row, claimId: 'invalid' },
  ])(
    'rejects malformed or unsupported stored event %# with a generic 400',
    async (invalid) => {
      findUnique.mockResolvedValue(invalid);
      await expect(service.findSubmissionEvent(row.id)).rejects.toMatchObject({
        status: 400,
        message: 'Invalid automation event',
      });
    },
  );

  it('propagates database failure instead of treating it as a missing event', async () => {
    const failure = new Error('Fictional event lookup failure');
    findUnique.mockRejectedValue(failure);
    await expect(service.findSubmissionEvent(row.id)).rejects.toBe(failure);
  });

  it('uses the supplied transaction without consulting the default client', async () => {
    await expect(
      service.findSubmissionEvent(row.id, tx),
    ).resolves.toMatchObject({ eventId: row.id });
    expect(transactionFind).toHaveBeenCalledTimes(1);
    expect(findUnique).not.toHaveBeenCalled();
  });

  it('propagates transaction failure without falling back to the default client', async () => {
    const failure = new Error('Fictional transaction lookup failure');
    transactionFind.mockRejectedValue(failure);
    await expect(service.findSubmissionEvent(row.id, tx)).rejects.toBe(failure);
    expect(findUnique).not.toHaveBeenCalled();
  });

  it('uses the supplied transaction to reconstruct an overdue event with its stored deadline', async () => {
    transactionFind.mockResolvedValue(overdueRow);
    await expect(
      service.findAssessmentOverdueEvent(row.id, tx),
    ).resolves.toEqual({
      eventId: row.id,
      type: 'assessment.overdue',
      schemaVersion: 1,
      occurredAt: '2026-12-10T04:00:00.123Z',
      data: { claimId: row.claimId, ...overdueRow.payload },
    });
    expect(findUnique).not.toHaveBeenCalled();
  });

  it('reports missing overdue events as 404', async () => {
    findUnique.mockResolvedValue(null);
    await expect(
      service.findAssessmentOverdueEvent(row.id),
    ).rejects.toMatchObject({ status: 404 });
  });

  it('rejects mismatched event types in both readers', async () => {
    await expect(
      service.findAssessmentOverdueEvent(row.id),
    ).rejects.toMatchObject({ status: 400 });
    findUnique.mockResolvedValue(overdueRow);
    await expect(service.findSubmissionEvent(row.id)).rejects.toMatchObject({
      status: 400,
    });
  });
});

describe('Notification preview transaction failures', () => {
  const eventId = '11111111-1111-4111-8111-111111111111';

  it('propagates a transaction-start failure without reading or writing', async () => {
    const failure = new Error('Fictional preview transaction start failure');
    const transaction = jest
      .fn<() => Promise<never>>()
      .mockRejectedValue(failure);
    const service = new NotificationPreviewService({
      $transaction: transaction,
    } as unknown as PrismaService);
    const read = jest.spyOn(service, 'findSubmissionEvent');
    await expect(service.processSubmission(eventId)).rejects.toBe(failure);
    expect(read).not.toHaveBeenCalled();
  });

  it('propagates commit failure instead of returning a processed confirmation', async () => {
    const failure = new Error('Fictional preview transaction commit failure');
    const tx = {
      notificationPreview: {
        createMany: jest
          .fn<() => Promise<{ count: number }>>()
          .mockResolvedValue({ count: 1 }),
        findUniqueOrThrow: jest
          .fn<() => Promise<{ id: string }>>()
          .mockResolvedValue({ id: '22222222-2222-4222-8222-222222222222' }),
      },
    } as unknown as Prisma.TransactionClient;
    const transaction = jest
      .fn<
        (
          callback: (
            tx: Prisma.TransactionClient,
          ) => Promise<DeliveryConfirmation>,
        ) => Promise<never>
      >()
      .mockImplementation(async (callback) => {
        await callback(tx);
        throw failure;
      });
    const service = new NotificationPreviewService({
      $transaction: transaction,
    } as unknown as PrismaService);
    jest.spyOn(service, 'findSubmissionEvent').mockResolvedValue({
      eventId,
      type: 'claim.submitted',
      schemaVersion: 1,
      occurredAt: '2026-12-10T04:00:00Z',
      data: {
        claimId: '33333333-3333-4333-8333-333333333333',
        storeId: '44444444-4444-4444-8444-444444444444',
      },
    });
    await expect(service.processSubmission(eventId)).rejects.toBe(failure);
  });
});

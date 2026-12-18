import 'reflect-metadata';
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { OutboxDispatcherService } from '../src/automation/outbox-dispatcher.service.js';
import type { OutboxService } from '../src/automation/outbox.service.js';
import type { PrismaService } from '../src/database/prisma.service.js';
import { OutboxStatus, Prisma } from '../src/generated/prisma/client.js';
import type { OutboxEvent } from '../src/generated/prisma/client.js';
import type { N8NWebhookClient } from '../src/automation/n8n-webhook-client.js';
import type { N8nDeliveryResult } from '../src/automation/n8n-delivery-result.js';

describe('Outbox dispatcher expired lease recovery', () => {
  const referenceTime = new Date('2026-12-11T04:00:30Z');
  const candidate: OutboxEvent & { leaseToken: string } = {
    id: '11111111-1111-4111-8111-111111111111',
    claimId: '22222222-2222-4222-8222-222222222222',
    eventType: 'claim.submitted',
    schemaVersion: 1,
    payload: {},
    deduplicationKey: 'fictional-recovery-unit',
    status: OutboxStatus.PROCESSING,
    occurredAt: referenceTime,
    createdAt: referenceTime,
    updatedAt: referenceTime,
    attemptCount: 2,
    attemptLimit: 5,
    nextAttemptAt: referenceTime,
    leaseToken: '33333333-3333-4333-8333-333333333333',
    leaseExpiresAt: referenceTime,
    deliveredAt: null,
    lastError: null,
  };
  const tx = {} as Prisma.TransactionClient;
  const findNextExpiredEvent = jest.fn<OutboxService['findNextExpiredEvent']>();
  const tryRecoverExpiredEvent =
    jest.fn<OutboxService['tryRecoverExpiredEvent']>();
  const finishExpiredAttempt = jest.fn<OutboxService['finishExpiredAttempt']>();
  const transaction =
    jest.fn<
      (
        callback: (tx: Prisma.TransactionClient) => Promise<boolean>,
        options: unknown,
      ) => Promise<boolean>
    >();
  const service = new OutboxDispatcherService(
    { $transaction: transaction } as unknown as PrismaService,
    {
      findNextExpiredEvent,
      tryRecoverExpiredEvent,
      finishExpiredAttempt,
    } as unknown as OutboxService,
    {} as N8NWebhookClient,
  );

  beforeEach(() => {
    findNextExpiredEvent.mockReset().mockResolvedValue(candidate);
    tryRecoverExpiredEvent.mockReset().mockResolvedValue(true);
    finishExpiredAttempt.mockReset().mockResolvedValue(undefined);
    transaction.mockReset().mockImplementation((callback) => callback(tx));
  });

  it('selects, conditionally recovers, and finishes expiry in one transaction', async () => {
    await expect(service.recoverNextExpiredEvent(referenceTime)).resolves.toBe(
      true,
    );
    expect(findNextExpiredEvent).toHaveBeenCalledWith(referenceTime, tx);
    expect(tryRecoverExpiredEvent).toHaveBeenCalledWith(
      candidate.id,
      candidate.leaseToken,
      candidate.attemptCount,
      candidate.attemptLimit,
      referenceTime,
      tx,
    );
    expect(finishExpiredAttempt).toHaveBeenCalledWith(
      candidate.id,
      candidate.leaseToken,
      referenceTime,
      tx,
    );
    expect(findNextExpiredEvent.mock.invocationCallOrder[0]).toBeLessThan(
      tryRecoverExpiredEvent.mock.invocationCallOrder[0],
    );
    expect(tryRecoverExpiredEvent.mock.invocationCallOrder[0]).toBeLessThan(
      finishExpiredAttempt.mock.invocationCallOrder[0],
    );
    expect(transaction).toHaveBeenCalledTimes(1);
    expect(transaction.mock.calls[0][1]).toEqual({
      isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
    });
  });

  it('does not write when no candidate exists', async () => {
    findNextExpiredEvent.mockResolvedValue(null);
    await expect(service.recoverNextExpiredEvent(referenceTime)).resolves.toBe(
      false,
    );
    expect(tryRecoverExpiredEvent).not.toHaveBeenCalled();
    expect(finishExpiredAttempt).not.toHaveBeenCalled();
  });

  it('rejects an inconsistent processing event with no lease token', async () => {
    findNextExpiredEvent.mockResolvedValue({ ...candidate, leaseToken: null });
    await expect(
      service.recoverNextExpiredEvent(referenceTime),
    ).rejects.toThrow('Processing event has no lease token');
    expect(tryRecoverExpiredEvent).not.toHaveBeenCalled();
    expect(finishExpiredAttempt).not.toHaveBeenCalled();
  });

  it('does not finish the attempt when another worker wins recovery', async () => {
    tryRecoverExpiredEvent.mockResolvedValue(false);
    await expect(service.recoverNextExpiredEvent(referenceTime)).resolves.toBe(
      false,
    );
    expect(finishExpiredAttempt).not.toHaveBeenCalled();
  });

  it('propagates selection failure without writing', async () => {
    const failure = new Error('Fictional recovery selection failure');
    findNextExpiredEvent.mockRejectedValue(failure);
    await expect(service.recoverNextExpiredEvent(referenceTime)).rejects.toBe(
      failure,
    );
    expect(tryRecoverExpiredEvent).not.toHaveBeenCalled();
    expect(finishExpiredAttempt).not.toHaveBeenCalled();
  });

  it('propagates recovery update failure without finishing the attempt', async () => {
    const failure = new Error('Fictional recovery update failure');
    tryRecoverExpiredEvent.mockRejectedValue(failure);
    await expect(service.recoverNextExpiredEvent(referenceTime)).rejects.toBe(
      failure,
    );
    expect(finishExpiredAttempt).not.toHaveBeenCalled();
  });

  it('propagates attempt expiry failure for rollback', async () => {
    const failure = new Error('Fictional recovery attempt failure');
    finishExpiredAttempt.mockRejectedValue(failure);
    await expect(service.recoverNextExpiredEvent(referenceTime)).rejects.toBe(
      failure,
    );
  });

  it('does not report recovery when committing fails', async () => {
    const failure = new Error('Fictional recovery commit failure');
    transaction.mockImplementation(async (callback) => {
      await callback(tx);
      throw failure;
    });
    await expect(service.recoverNextExpiredEvent(referenceTime)).rejects.toBe(
      failure,
    );
  });
});

describe('Outbox dispatcher failure transaction', () => {
  const eventId = '11111111-1111-4111-8111-111111111111';
  const leaseToken = '22222222-2222-4222-8222-222222222222';
  const referenceTime = new Date('2026-12-11T04:00:01Z');
  const failure: Extract<N8nDeliveryResult, { status: 'failed' }> = {
    status: 'failed',
    httpStatus: null,
    reason: 'timeout',
    retryable: true,
  };
  const tx = {} as Prisma.TransactionClient;
  const tryRecordFailure = jest.fn<OutboxService['tryRecordFailure']>();
  const finishFailedAttempt = jest.fn<OutboxService['finishFailedAttempt']>();
  const transaction =
    jest.fn<
      (
        callback: (tx: Prisma.TransactionClient) => Promise<boolean>,
        options: unknown,
      ) => Promise<boolean>
    >();
  const service = new OutboxDispatcherService(
    { $transaction: transaction } as unknown as PrismaService,
    { tryRecordFailure, finishFailedAttempt } as unknown as OutboxService,
    {} as N8NWebhookClient,
  );

  beforeEach(() => {
    tryRecordFailure.mockReset().mockResolvedValue(true);
    finishFailedAttempt.mockReset().mockResolvedValue(undefined);
    transaction.mockReset().mockImplementation((callback) => callback(tx));
  });

  it('records both failure updates in order in one ReadCommitted transaction', async () => {
    await expect(
      service.failDelivery(eventId, leaseToken, 3, 5, failure, referenceTime),
    ).resolves.toBe(true);
    expect(tryRecordFailure).toHaveBeenCalledWith(
      eventId,
      leaseToken,
      3,
      5,
      failure,
      referenceTime,
      tx,
    );
    expect(finishFailedAttempt).toHaveBeenCalledWith(
      eventId,
      leaseToken,
      failure,
      referenceTime,
      tx,
    );
    expect(tryRecordFailure.mock.invocationCallOrder[0]).toBeLessThan(
      finishFailedAttempt.mock.invocationCallOrder[0],
    );
    expect(transaction).toHaveBeenCalledTimes(1);
    expect(transaction.mock.calls[0][1]).toEqual({
      isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
    });
  });

  it('does not finish an attempt after ownership is lost', async () => {
    tryRecordFailure.mockResolvedValue(false);
    await expect(
      service.failDelivery(eventId, leaseToken, 3, 5, failure, referenceTime),
    ).resolves.toBe(false);
    expect(finishFailedAttempt).not.toHaveBeenCalled();
  });

  it('propagates event update failure without finishing the attempt', async () => {
    const error = new Error('Fictional failure event update error');
    tryRecordFailure.mockRejectedValue(error);
    await expect(
      service.failDelivery(eventId, leaseToken, 3, 5, failure, referenceTime),
    ).rejects.toBe(error);
    expect(finishFailedAttempt).not.toHaveBeenCalled();
  });

  it('propagates attempt update failure for rollback', async () => {
    const error = new Error('Fictional failure attempt update error');
    finishFailedAttempt.mockRejectedValue(error);
    await expect(
      service.failDelivery(eventId, leaseToken, 3, 5, failure, referenceTime),
    ).rejects.toBe(error);
  });

  it('does not update either record if the transaction cannot start', async () => {
    const error = new Error('Fictional failure transaction start error');
    transaction.mockRejectedValue(error);
    await expect(
      service.failDelivery(eventId, leaseToken, 3, 5, failure, referenceTime),
    ).rejects.toBe(error);
    expect(tryRecordFailure).not.toHaveBeenCalled();
    expect(finishFailedAttempt).not.toHaveBeenCalled();
  });

  it('does not report success if committing fails', async () => {
    const error = new Error('Fictional failure transaction commit error');
    transaction.mockImplementation(async (callback) => {
      await callback(tx);
      throw error;
    });
    await expect(
      service.failDelivery(eventId, leaseToken, 3, 5, failure, referenceTime),
    ).rejects.toBe(error);
  });
});

describe('Outbox dispatcher completion transaction', () => {
  const eventId = '11111111-1111-4111-8111-111111111111';
  const leaseToken = '22222222-2222-4222-8222-222222222222';
  const referenceTime = new Date('2026-12-11T04:00:01Z');
  const tx = {} as Prisma.TransactionClient;
  const tryMarkDelivered = jest.fn<OutboxService['tryMarkDelivered']>();
  const finishSuccessfulAttempt =
    jest.fn<OutboxService['finishSuccessfulAttempt']>();
  const transaction =
    jest.fn<
      (
        callback: (tx: Prisma.TransactionClient) => Promise<boolean>,
        options: unknown,
      ) => Promise<boolean>
    >();
  const service = new OutboxDispatcherService(
    { $transaction: transaction } as unknown as PrismaService,
    { tryMarkDelivered, finishSuccessfulAttempt } as unknown as OutboxService,
    {} as N8NWebhookClient,
  );

  beforeEach(() => {
    tryMarkDelivered.mockReset().mockResolvedValue(true);
    finishSuccessfulAttempt.mockReset().mockResolvedValue(undefined);
    transaction.mockReset().mockImplementation((callback) => callback(tx));
  });

  it('completes both writes in order with the same transaction and completion time', async () => {
    await expect(
      service.completeDelivery(eventId, leaseToken, 201, referenceTime),
    ).resolves.toBe(true);
    expect(tryMarkDelivered).toHaveBeenCalledWith(
      eventId,
      leaseToken,
      referenceTime,
      tx,
    );
    expect(finishSuccessfulAttempt).toHaveBeenCalledWith(
      eventId,
      leaseToken,
      201,
      referenceTime,
      tx,
    );
    expect(tryMarkDelivered.mock.invocationCallOrder[0]).toBeLessThan(
      finishSuccessfulAttempt.mock.invocationCallOrder[0],
    );
    expect(transaction).toHaveBeenCalledTimes(1);
    expect(transaction.mock.calls[0][1]).toEqual({
      isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
    });
  });

  it('does not finish an attempt after ownership is lost', async () => {
    tryMarkDelivered.mockResolvedValue(false);
    await expect(
      service.completeDelivery(eventId, leaseToken, 200, referenceTime),
    ).resolves.toBe(false);
    expect(finishSuccessfulAttempt).not.toHaveBeenCalled();
  });

  it('propagates an event update failure without finishing the attempt', async () => {
    const failure = new Error('Fictional completion event failure');
    tryMarkDelivered.mockRejectedValue(failure);
    await expect(
      service.completeDelivery(eventId, leaseToken, 200, referenceTime),
    ).rejects.toBe(failure);
    expect(finishSuccessfulAttempt).not.toHaveBeenCalled();
  });

  it('propagates attempt update failure to roll back the transaction', async () => {
    const failure = new Error('Fictional completion attempt failure');
    finishSuccessfulAttempt.mockRejectedValue(failure);
    await expect(
      service.completeDelivery(eventId, leaseToken, 200, referenceTime),
    ).rejects.toBe(failure);
  });

  it('propagates transaction start failure without running either write', async () => {
    const failure = new Error('Fictional completion transaction start failure');
    transaction.mockRejectedValue(failure);
    await expect(
      service.completeDelivery(eventId, leaseToken, 200, referenceTime),
    ).rejects.toBe(failure);
    expect(tryMarkDelivered).not.toHaveBeenCalled();
    expect(finishSuccessfulAttempt).not.toHaveBeenCalled();
  });

  it('does not report success if committing the transaction fails', async () => {
    const failure = new Error('Fictional completion commit failure');
    transaction.mockImplementation(async (callback) => {
      await callback(tx);
      throw failure;
    });
    await expect(
      service.completeDelivery(eventId, leaseToken, 200, referenceTime),
    ).rejects.toBe(failure);
  });
});

describe('Outbox dispatcher claim transaction', () => {
  const referenceTime = new Date('2026-12-11T04:00:00Z');
  const candidate: OutboxEvent = {
    id: '11111111-1111-4111-8111-111111111111',
    claimId: '22222222-2222-4222-8222-222222222222',
    eventType: 'claim.submitted',
    schemaVersion: 1,
    payload: { storeId: '33333333-3333-4333-8333-333333333333' },
    deduplicationKey: 'fictional-unit-event',
    status: OutboxStatus.PENDING,
    occurredAt: referenceTime,
    createdAt: referenceTime,
    updatedAt: referenceTime,
    attemptCount: 0,
    attemptLimit: 5,
    nextAttemptAt: referenceTime,
    leaseToken: null,
    leaseExpiresAt: null,
    deliveredAt: null,
    lastError: null,
  };
  const claimed: OutboxEvent = {
    ...candidate,
    status: OutboxStatus.PROCESSING,
    attemptCount: 1,
    leaseToken: '44444444-4444-4444-8444-444444444444',
    leaseExpiresAt: new Date(referenceTime.getTime() + 30_000),
  };
  const tx = {} as Prisma.TransactionClient;
  const findNextPendingEvent = jest.fn<OutboxService['findNextPendingEvent']>();
  const tryClaimEvent = jest.fn<OutboxService['tryClaimEvent']>();
  const isConfigured = jest.fn<N8NWebhookClient['isConfigured']>();
  const transaction =
    jest.fn<
      (
        callback: (tx: Prisma.TransactionClient) => Promise<OutboxEvent | null>,
        options: unknown,
      ) => Promise<OutboxEvent | null>
    >();
  const service = new OutboxDispatcherService(
    { $transaction: transaction } as unknown as PrismaService,
    { findNextPendingEvent, tryClaimEvent } as unknown as OutboxService,
    { isConfigured } as unknown as N8NWebhookClient,
  );

  beforeEach(() => {
    isConfigured.mockReset().mockReturnValue(true);
    findNextPendingEvent.mockReset().mockResolvedValue(candidate);
    tryClaimEvent.mockReset().mockResolvedValue(claimed);
    transaction.mockReset().mockImplementation((callback) => callback(tx));
  });

  it('does not start a transaction, select or claim when delivery is disabled', async () => {
    isConfigured.mockReturnValue(false);
    await expect(service.claimNextEvent(referenceTime)).resolves.toBeNull();
    expect(isConfigured).toHaveBeenCalledTimes(1);
    expect(transaction).not.toHaveBeenCalled();
    expect(findNextPendingEvent).not.toHaveBeenCalled();
    expect(tryClaimEvent).not.toHaveBeenCalled();
  });

  it('returns the claimed event and uses one ReadCommitted transaction and reference time', async () => {
    await expect(service.claimNextEvent(referenceTime)).resolves.toBe(claimed);
    expect(findNextPendingEvent).toHaveBeenCalledWith(referenceTime, tx);
    expect(tryClaimEvent).toHaveBeenCalledWith(candidate, referenceTime, tx);
    expect(transaction).toHaveBeenCalledTimes(1);
    expect(transaction.mock.calls[0][1]).toEqual({
      isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
    });
  });

  it('returns null without attempting ownership when no candidate exists', async () => {
    findNextPendingEvent.mockResolvedValue(null);
    await expect(service.claimNextEvent(referenceTime)).resolves.toBeNull();
    expect(tryClaimEvent).not.toHaveBeenCalled();
  });

  it('returns null when a candidate was selected but ownership was not acquired', async () => {
    tryClaimEvent.mockResolvedValue(null);
    await expect(service.claimNextEvent(referenceTime)).resolves.toBeNull();
  });

  it('propagates selection failure without attempting ownership', async () => {
    const failure = new Error('Fictional dispatcher selection failure');
    findNextPendingEvent.mockRejectedValue(failure);
    await expect(service.claimNextEvent(referenceTime)).rejects.toBe(failure);
    expect(tryClaimEvent).not.toHaveBeenCalled();
  });

  it('propagates ownership failure instead of returning the unclaimed candidate', async () => {
    const failure = new Error('Fictional dispatcher ownership failure');
    tryClaimEvent.mockRejectedValue(failure);
    await expect(service.claimNextEvent(referenceTime)).rejects.toBe(failure);
  });

  it('does not query when the transaction cannot start', async () => {
    const failure = new Error('Fictional dispatcher transaction start failure');
    transaction.mockRejectedValue(failure);
    await expect(service.claimNextEvent(referenceTime)).rejects.toBe(failure);
    expect(findNextPendingEvent).not.toHaveBeenCalled();
    expect(tryClaimEvent).not.toHaveBeenCalled();
  });

  it('propagates commit failure after the callback has produced an event', async () => {
    const failure = new Error('Fictional dispatcher commit failure');
    transaction.mockImplementationOnce(async (callback) => {
      await callback(tx);
      throw failure;
    });
    await expect(service.claimNextEvent(referenceTime)).rejects.toBe(failure);
  });

  it('does not expose the claimed event until transaction completion', async () => {
    let complete!: () => void;
    let entered!: () => void;
    const ready = new Promise<void>((resolve) => {
      entered = resolve;
    });
    const gate = new Promise<void>((resolve) => {
      complete = resolve;
    });
    transaction.mockImplementationOnce(async (callback) => {
      const result = await callback(tx);
      entered();
      await gate;
      return result;
    });
    let settled = false;
    const pending = service.claimNextEvent(referenceTime).then((result) => {
      settled = true;
      return result;
    });
    await ready;
    expect(settled).toBe(false);
    complete();
    await expect(pending).resolves.toBe(claimed);
  });
});

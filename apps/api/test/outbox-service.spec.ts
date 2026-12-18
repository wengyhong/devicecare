import 'reflect-metadata';
import { describe, expect, it, jest } from '@jest/globals';
import { OutboxService } from '../src/automation/outbox.service.js';
import type { Prisma } from '../src/generated/prisma/client.js';
import { DecisionOutcome } from '../src/generated/prisma/enums.js';

describe('Decision-recorded outbox enqueue', () => {
  const claimId = '11111111-1111-4111-8111-111111111111';
  const storeId = '22222222-2222-4222-8222-222222222222';
  const decisionId = '33333333-3333-4333-8333-333333333333';
  const occurredAt = new Date('2026-12-18T04:00:00.123Z');

  it.each(Object.values(DecisionOutcome))(
    'enqueues %s in the supplied transaction with a stable decision key',
    async (outcome) => {
      const saved = { id: 'fictional-event' };
      const create = jest
        .fn<(query: unknown) => Promise<typeof saved>>()
        .mockResolvedValue(saved);
      const tx = {
        outboxEvent: { create },
      } as unknown as Prisma.TransactionClient;

      await expect(
        new OutboxService().enqueueDecisionRecorded(
          claimId,
          storeId,
          decisionId,
          outcome,
          occurredAt,
          tx,
        ),
      ).resolves.toBe(saved);

      expect(create).toHaveBeenCalledTimes(1);
      expect(create).toHaveBeenCalledWith({
        data: {
          claimId,
          eventType: 'decision.recorded',
          schemaVersion: 1,
          payload: { storeId, decisionId, outcome },
          deduplicationKey: `decision.recorded:${decisionId}`,
          occurredAt,
        },
      });
    },
  );

  it('propagates an insertion failure to the calling transaction', async () => {
    const failure = new Error('Fictional decision event insertion failure');
    const create = jest
      .fn<(query: unknown) => Promise<never>>()
      .mockRejectedValue(failure);
    const tx = {
      outboxEvent: { create },
    } as unknown as Prisma.TransactionClient;

    await expect(
      new OutboxService().enqueueDecisionRecorded(
        claimId,
        storeId,
        decisionId,
        DecisionOutcome.REJECTION,
        occurredAt,
        tx,
      ),
    ).rejects.toBe(failure);
    expect(create).toHaveBeenCalledTimes(1);
  });
});

describe('Outbox enqueue failure handling', () => {
  it('propagates the supplied transaction failure instead of reporting an enqueue success', async () => {
    const failure = new Error('Fictional outbox database failure');
    const create = jest
      .fn<(query: unknown) => Promise<never>>()
      .mockRejectedValue(failure);
    const tx = {
      outboxEvent: { create },
    } as unknown as Prisma.TransactionClient;
    await expect(
      new OutboxService().enqueueClaimSubmitted(
        '11111111-1111-4111-8111-111111111111',
        '22222222-2222-4222-8222-222222222222',
        new Date('2026-12-10T04:00:00Z'),
        tx,
      ),
    ).rejects.toBe(failure);
    expect(create).toHaveBeenCalledTimes(1);
  });
});

describe('Conditional outbox claim failure handling', () => {
  it('propagates update failure without recording an attempt', async () => {
    const failure = new Error('Fictional event claim failure');
    const updateMany = jest
      .fn<(query: unknown) => Promise<never>>()
      .mockRejectedValue(failure);
    const create = jest.fn();
    const tx = {
      outboxEvent: { updateMany },
      outboxDeliveryAttempt: { create },
    } as unknown as Prisma.TransactionClient;
    await expect(
      new OutboxService().tryClaimEvent(
        {
          id: '11111111-1111-4111-8111-111111111111',
          attemptCount: 0,
          attemptLimit: 5,
        },
        new Date('2026-12-10T04:00:00Z'),
        tx,
      ),
    ).rejects.toBe(failure);
    expect(create).not.toHaveBeenCalled();
  });
});

describe('Exhausted event ownership', () => {
  it.each([5, 6])(
    'rejects count %s at or above the limit without database writes',
    async (attemptCount) => {
      const updateMany = jest.fn();
      const create = jest.fn();
      const tx = {
        outboxEvent: { updateMany },
        outboxDeliveryAttempt: { create },
      } as unknown as Prisma.TransactionClient;
      await expect(
        new OutboxService().tryClaimEvent(
          { id: 'fictional-event', attemptCount, attemptLimit: 5 },
          new Date(),
          tx,
        ),
      ).resolves.toBeNull();
      expect(updateMany).not.toHaveBeenCalled();
      expect(create).not.toHaveBeenCalled();
    },
  );
});

describe('Due outbox event selection failure handling', () => {
  it('propagates query failure instead of reporting that there is no pending work', async () => {
    const failure = new Error('Fictional pending-event query failure');
    const findFirst = jest
      .fn<(query: unknown) => Promise<never>>()
      .mockRejectedValue(failure);
    const tx = {
      outboxEvent: {
        findFirst,
        fields: { attemptLimit: 'fictional-column-reference' },
      },
    } as unknown as Prisma.TransactionClient;
    await expect(
      new OutboxService().findNextPendingEvent(
        new Date('2026-12-10T04:00:00Z'),
        tx,
      ),
    ).rejects.toBe(failure);
  });
});

describe('Conditional delivery completion failure handling', () => {
  it('propagates a database failure instead of reporting successful delivery or lost ownership', async () => {
    const failure = new Error('Fictional delivery update failure');
    const updateMany = jest
      .fn<() => Promise<never>>()
      .mockRejectedValue(failure);
    const tx = {
      outboxEvent: { updateMany },
    } as unknown as Prisma.TransactionClient;
    await expect(
      new OutboxService().tryMarkDelivered(
        '11111111-1111-4111-8111-111111111111',
        '22222222-2222-4222-8222-222222222222',
        new Date('2026-12-11T04:00:00Z'),
        tx,
      ),
    ).rejects.toBe(failure);
  });
});

describe('Successful attempt completion failure handling', () => {
  it('propagates the database error so the caller transaction can roll back', async () => {
    const failure = new Error('Fictional attempt completion failure');
    const updateMany = jest
      .fn<() => Promise<never>>()
      .mockRejectedValue(failure);
    const tx = {
      outboxDeliveryAttempt: { updateMany },
    } as unknown as Prisma.TransactionClient;
    await expect(
      new OutboxService().finishSuccessfulAttempt(
        '11111111-1111-4111-8111-111111111111',
        '22222222-2222-4222-8222-222222222222',
        200,
        new Date('2026-12-11T04:00:00Z'),
        tx,
      ),
    ).rejects.toBe(failure);
  });
});

describe('Delivery failure recording database failure handling', () => {
  it('propagates an update failure rather than treating it as lost ownership', async () => {
    const failure = new Error('Fictional failure-recording database error');
    const updateMany = jest
      .fn<() => Promise<never>>()
      .mockRejectedValue(failure);
    const tx = {
      outboxEvent: { updateMany },
    } as unknown as Prisma.TransactionClient;
    await expect(
      new OutboxService().tryRecordFailure(
        '11111111-1111-4111-8111-111111111111',
        '22222222-2222-4222-8222-222222222222',
        1,
        5,
        {
          status: 'failed',
          httpStatus: null,
          reason: 'network',
          retryable: true,
        },
        new Date('2026-12-11T04:00:00Z'),
        tx,
      ),
    ).rejects.toBe(failure);
  });
});

describe('Failed attempt completion database failure handling', () => {
  it('propagates the database failure so the caller transaction can roll back', async () => {
    const failure = new Error('Fictional failed attempt database error');
    const updateMany = jest
      .fn<() => Promise<never>>()
      .mockRejectedValue(failure);
    const tx = {
      outboxDeliveryAttempt: { updateMany },
    } as unknown as Prisma.TransactionClient;
    await expect(
      new OutboxService().finishFailedAttempt(
        '11111111-1111-4111-8111-111111111111',
        '22222222-2222-4222-8222-222222222222',
        {
          status: 'failed',
          httpStatus: null,
          reason: 'network',
          retryable: true,
        },
        new Date('2026-12-11T04:00:00Z'),
        tx,
      ),
    ).rejects.toBe(failure);
  });
});

describe('Expired lease selection failure handling', () => {
  it('propagates query failure instead of reporting no expired work', async () => {
    const failure = new Error('Fictional expired lease query error');
    const findFirst = jest
      .fn<() => Promise<never>>()
      .mockRejectedValue(failure);
    const tx = {
      outboxEvent: { findFirst },
    } as unknown as Prisma.TransactionClient;
    await expect(
      new OutboxService().findNextExpiredEvent(
        new Date('2026-12-11T04:00:00Z'),
        tx,
      ),
    ).rejects.toBe(failure);
  });
});

describe('Expired event recovery database failure handling', () => {
  it('propagates update failure instead of reporting no recovery', async () => {
    const failure = new Error('Fictional recovery database failure');
    const updateMany = jest
      .fn<() => Promise<never>>()
      .mockRejectedValue(failure);
    const tx = {
      outboxEvent: { updateMany },
    } as unknown as Prisma.TransactionClient;
    await expect(
      new OutboxService().tryRecoverExpiredEvent(
        '11111111-1111-4111-8111-111111111111',
        '22222222-2222-4222-8222-222222222222',
        1,
        5,
        new Date('2026-12-11T04:00:00Z'),
        tx,
      ),
    ).rejects.toBe(failure);
  });
});

describe('Expired attempt completion database failure handling', () => {
  it('propagates update failure so the recovery transaction can roll back', async () => {
    const failure = new Error('Fictional attempt expiry database error');
    const updateMany = jest
      .fn<() => Promise<never>>()
      .mockRejectedValue(failure);
    const tx = {
      outboxDeliveryAttempt: { updateMany },
    } as unknown as Prisma.TransactionClient;
    await expect(
      new OutboxService().finishExpiredAttempt(
        '11111111-1111-4111-8111-111111111111',
        '22222222-2222-4222-8222-222222222222',
        new Date('2026-12-11T04:00:00Z'),
        tx,
      ),
    ).rejects.toBe(failure);
  });
});

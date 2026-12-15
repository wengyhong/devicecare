import 'reflect-metadata';
import { describe, expect, it, jest } from '@jest/globals';
import { OverdueAssessmentScanService } from '../src/automation/overdue-assessment-scan.service.js';
import type { OutboxService } from '../src/automation/outbox.service.js';
import type { PrismaService } from '../src/database/prisma.service.js';
import { Prisma } from '../src/generated/prisma/client.js';

describe('One-shot overdue assessment scan', () => {
  const referenceTime = new Date('2026-12-15T02:42:23.003Z');
  const slaHours = 48;

  function fixture() {
    const tx = {} as Prisma.TransactionClient;
    const enqueue = jest
      .fn<OutboxService['enqueueOverdueAssessmentBatch']>()
      .mockResolvedValue(2);
    const transaction = jest
      .fn<
        (
          callback: (client: Prisma.TransactionClient) => Promise<number>,
          options: unknown,
        ) => Promise<number>
      >()
      .mockImplementation((callback) => callback(tx));
    const service = new OverdueAssessmentScanService(
      { $transaction: transaction } as unknown as PrismaService,
      { enqueueOverdueAssessmentBatch: enqueue } as unknown as OutboxService,
    );
    return { service, tx, enqueue, transaction };
  }

  it('passes one reference time and the SLA to the batch within the transaction', async () => {
    const { service, tx, enqueue, transaction } = fixture();
    await expect(service.runOnce(referenceTime, slaHours)).resolves.toBe(2);
    expect(enqueue).toHaveBeenCalledTimes(1);
    expect(enqueue).toHaveBeenCalledWith(referenceTime, slaHours, tx);
    expect(transaction).toHaveBeenCalledWith(expect.any(Function), {
      isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
    });
  });

  it('propagates a batch failure so the transaction can roll back', async () => {
    const { service, enqueue } = fixture();
    const failure = new Error('Fictional batch failure');
    enqueue.mockRejectedValue(failure);
    await expect(service.runOnce(referenceTime, slaHours)).rejects.toBe(
      failure,
    );
  });

  it('does not report successful inserts when the commit fails', async () => {
    const { service, tx, transaction, enqueue } = fixture();
    const failure = new Error('Fictional commit failure');
    transaction.mockImplementation(async (callback) => {
      await callback(tx);
      throw failure;
    });
    await expect(service.runOnce(referenceTime, slaHours)).rejects.toBe(
      failure,
    );
    expect(enqueue).toHaveBeenCalledTimes(1);
  });
});

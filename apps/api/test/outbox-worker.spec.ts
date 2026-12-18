import 'reflect-metadata';
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  jest,
} from '@jest/globals';
import { Logger } from '@nestjs/common';
import { OutboxWorkerService } from '../src/automation/outbox-worker.service.js';
import type { OutboxDispatcherService } from '../src/automation/outbox-dispatcher.service.js';
import { N8NWebhookClient } from '../src/automation/n8n-webhook-client.js';
import type { OutboxDispatchResult } from '../src/automation/outbox-dispatch-result.js';

describe('Outbox worker cycle', () => {
  const recover = jest.fn<OutboxDispatcherService['recoverNextExpiredEvent']>();
  const dispatch = jest.fn<OutboxDispatcherService['dispatchNext']>();
  const worker = new OutboxWorkerService(
    {
      recoverNextExpiredEvent: recover,
      dispatchNext: dispatch,
    } as unknown as OutboxDispatcherService,
    new N8NWebhookClient(null),
  );

  beforeEach(() => {
    recover.mockReset().mockResolvedValue(true);
    dispatch.mockReset().mockResolvedValue({ status: 'idle' });
  });

  it('waits for recovery before dispatching and returns the dispatch outcome', async () => {
    let finishRecovery!: (value: boolean) => void;
    recover.mockReturnValue(
      new Promise((resolve) => {
        finishRecovery = resolve;
      }),
    );
    const outcome = {
      status: 'delivered',
      eventId: '11111111-1111-4111-8111-111111111111',
    } as const;
    dispatch.mockResolvedValue(outcome);
    const before = Date.now();
    const pending = worker.runOnce();
    const after = Date.now();
    expect(recover).toHaveBeenCalledTimes(1);
    const referenceTime = recover.mock.calls[0][0];
    expect(referenceTime.getTime()).toBeGreaterThanOrEqual(before);
    expect(referenceTime.getTime()).toBeLessThanOrEqual(after);
    expect(dispatch).not.toHaveBeenCalled();
    finishRecovery(true);
    await expect(pending).resolves.toEqual(outcome);
    expect(dispatch).toHaveBeenCalledTimes(1);
  });

  it('still dispatches when no expired event was recovered', async () => {
    recover.mockResolvedValue(false);
    await expect(worker.runOnce()).resolves.toEqual({ status: 'idle' });
    expect(dispatch).toHaveBeenCalledTimes(1);
  });

  it('propagates recovery failure without dispatching', async () => {
    const failure = new Error('Fictional worker recovery failure');
    recover.mockRejectedValue(failure);
    await expect(worker.runOnce()).rejects.toBe(failure);
    expect(dispatch).not.toHaveBeenCalled();
  });

  it('propagates dispatch failure after recovery finishes', async () => {
    const failure = new Error('Fictional worker dispatch failure');
    dispatch.mockRejectedValue(failure);
    await expect(worker.runOnce()).rejects.toBe(failure);
    expect(recover).toHaveBeenCalledTimes(1);
  });
});

describe('Outbox worker polling lifecycle', () => {
  const recover = jest.fn<OutboxDispatcherService['recoverNextExpiredEvent']>();
  const dispatch = jest.fn<OutboxDispatcherService['dispatchNext']>();
  let worker: OutboxWorkerService;

  beforeEach(() => {
    jest.useFakeTimers();
    recover.mockReset().mockResolvedValue(false);
    dispatch.mockReset().mockResolvedValue({ status: 'idle' });
    jest.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    worker = new OutboxWorkerService(
      {
        recoverNextExpiredEvent: recover,
        dispatchNext: dispatch,
      } as unknown as OutboxDispatcherService,
      new N8NWebhookClient({
        webhookUrl: 'http://localhost:5678/webhook/fictional-worker',
        webhookSecret: 'fictional-worker-secret',
      }),
    );
  });

  afterEach(async () => {
    await worker.onModuleDestroy();
    expect(jest.getTimerCount()).toBe(0);
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  it('does not schedule or query anything when delivery is unconfigured', async () => {
    worker = new OutboxWorkerService(
      {
        recoverNextExpiredEvent: recover,
        dispatchNext: dispatch,
      } as unknown as OutboxDispatcherService,
      new N8NWebhookClient(null),
    );
    worker.onApplicationBootstrap();
    expect(jest.getTimerCount()).toBe(0);
    await jest.advanceTimersByTimeAsync(5000);
    expect(recover).not.toHaveBeenCalled();
    expect(dispatch).not.toHaveBeenCalled();
  });

  it('waits one second before starting and then polls repeatedly', async () => {
    worker.onApplicationBootstrap();
    await jest.advanceTimersByTimeAsync(999);
    expect(recover).not.toHaveBeenCalled();
    await jest.advanceTimersByTimeAsync(1);
    expect(recover).toHaveBeenCalledTimes(1);
    expect(dispatch).toHaveBeenCalledTimes(1);
    await jest.advanceTimersByTimeAsync(1000);
    expect(dispatch).toHaveBeenCalledTimes(2);
  });

  it('does not create another polling chain on repeated startup calls', async () => {
    worker.onApplicationBootstrap();
    worker.onApplicationBootstrap();
    expect(jest.getTimerCount()).toBe(1);
    await jest.advanceTimersByTimeAsync(2000);
    expect(dispatch).toHaveBeenCalledTimes(2);
    expect(jest.getTimerCount()).toBe(1);
  });

  it('does not overlap cycles and waits a full second after completion', async () => {
    let finish!: (result: OutboxDispatchResult) => void;
    dispatch.mockReturnValueOnce(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    worker.onApplicationBootstrap();
    await jest.advanceTimersByTimeAsync(6000);
    expect(recover).toHaveBeenCalledTimes(1);
    expect(dispatch).toHaveBeenCalledTimes(1);
    expect(jest.getTimerCount()).toBe(0);
    finish({ status: 'idle' });
    await jest.advanceTimersByTimeAsync(0);
    expect(jest.getTimerCount()).toBe(1);
    await jest.advanceTimersByTimeAsync(999);
    expect(dispatch).toHaveBeenCalledTimes(1);
    await jest.advanceTimersByTimeAsync(1);
    expect(dispatch).toHaveBeenCalledTimes(2);
  });

  it('logs a controlled recovery error and continues polling', async () => {
    recover.mockRejectedValueOnce(
      new Error('Fictional sensitive recovery details'),
    );
    worker.onApplicationBootstrap();
    await jest.advanceTimersByTimeAsync(1000);
    expect(dispatch).not.toHaveBeenCalled();
    expect(Logger.prototype.error).toHaveBeenCalledTimes(1);
    expect(Logger.prototype.error).toHaveBeenCalledWith(
      'Automation worker cycle failed',
    );
    await jest.advanceTimersByTimeAsync(1000);
    expect(recover).toHaveBeenCalledTimes(2);
    expect(dispatch).toHaveBeenCalledTimes(1);
  });

  it('logs a controlled dispatch error and continues polling', async () => {
    dispatch.mockRejectedValueOnce(
      new Error('Fictional sensitive dispatch details'),
    );
    worker.onApplicationBootstrap();
    await jest.advanceTimersByTimeAsync(2000);
    expect(dispatch).toHaveBeenCalledTimes(2);
    expect(Logger.prototype.error).toHaveBeenCalledTimes(1);
    expect(Logger.prototype.error).toHaveBeenCalledWith(
      'Automation worker cycle failed',
    );
  });

  it.each([
    { status: 'delivered', eventId: '11111111-1111-4111-8111-111111111111' },
    {
      status: 'attempt_failed',
      eventId: '11111111-1111-4111-8111-111111111111',
      reason: 'network',
    },
    { status: 'lease_lost', eventId: '11111111-1111-4111-8111-111111111111' },
  ] as const)('logs the bounded $status result', async (result) => {
    dispatch.mockResolvedValue(result);
    worker.onApplicationBootstrap();
    await jest.advanceTimersByTimeAsync(1000);
    expect(Logger.prototype.log).toHaveBeenCalledTimes(1);
    expect(Logger.prototype.log).toHaveBeenCalledWith(result);
  });

  it.each([{ status: 'idle' }, { status: 'disabled' }] as const)(
    'does not log repetitive $status results',
    async (result) => {
      dispatch.mockResolvedValue(result);
      worker.onApplicationBootstrap();
      await jest.advanceTimersByTimeAsync(2000);
      expect(Logger.prototype.log).not.toHaveBeenCalled();
    },
  );

  it('cancels a pending timer on shutdown', async () => {
    worker.onApplicationBootstrap();
    await worker.onModuleDestroy();
    await jest.advanceTimersByTimeAsync(5000);
    expect(dispatch).not.toHaveBeenCalled();
    expect(recover).not.toHaveBeenCalled();
  });

  it('waits for an active cycle on shutdown and never reschedules it', async () => {
    let finish!: (result: OutboxDispatchResult) => void;
    dispatch.mockReturnValueOnce(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    worker.onApplicationBootstrap();
    await jest.advanceTimersByTimeAsync(1000);
    let stopped = false;
    const stopping = worker.onModuleDestroy().then(() => {
      stopped = true;
    });
    await Promise.resolve();
    expect(stopped).toBe(false);
    finish({ status: 'idle' });
    await stopping;
    await jest.advanceTimersByTimeAsync(5000);
    expect(dispatch).toHaveBeenCalledTimes(1);
    expect(jest.getTimerCount()).toBe(0);
  });

  it('finishes shutdown even if the active cycle fails', async () => {
    let reject!: (reason: Error) => void;
    dispatch.mockReturnValueOnce(
      new Promise((_resolve, rejectPromise) => {
        reject = rejectPromise;
      }),
    );
    worker.onApplicationBootstrap();
    await jest.advanceTimersByTimeAsync(1000);
    const stopping = worker.onModuleDestroy();
    reject(new Error('Fictional shutdown cycle failure'));
    await expect(stopping).resolves.toBeUndefined();
    await jest.advanceTimersByTimeAsync(5000);
    expect(dispatch).toHaveBeenCalledTimes(1);
    expect(Logger.prototype.error).toHaveBeenCalledWith(
      'Automation worker cycle failed',
    );
  });
});

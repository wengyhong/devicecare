import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  jest,
} from '@jest/globals';
import { N8NWebhookClient } from '../src/automation/n8n-webhook-client.js';
import type { OverdueAssessmentScanService } from '../src/automation/overdue-assessment-scan.service.js';
import { OverdueAssessmentWorkerService } from '../src/automation/overdue-assessment-worker.service.js';

describe('Overdue assessment timer', () => {
  const startedAt = new Date('2026-12-15T02:42:23.003Z');
  const runOnce = jest.fn<OverdueAssessmentScanService['runOnce']>();
  let worker: OverdueAssessmentWorkerService;

  function createWorker(client: N8NWebhookClient) {
    return new OverdueAssessmentWorkerService(
      { runOnce } as unknown as OverdueAssessmentScanService,
      client,
      36,
    );
  }

  beforeEach(() => {
    jest.useFakeTimers({ now: startedAt });
    runOnce.mockReset().mockResolvedValue(0);
    worker = createWorker(
      new N8NWebhookClient({
        webhookUrl: 'http://localhost:5678/webhook/fictional-overdue',
        webhookSecret: 'fictional-webhook-secret',
      }),
    );
    jest.spyOn(Logger.prototype, 'log').mockImplementation(() => {});
    jest.spyOn(Logger.prototype, 'error').mockImplementation(() => {});
  });

  afterEach(async () => {
    await worker.onModuleDestroy();
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  it('starts one timer and waits a full minute before passing the current time and configured SLA', async () => {
    worker.onApplicationBootstrap();
    worker.onApplicationBootstrap();
    await jest.advanceTimersByTimeAsync(59_999);
    expect(runOnce).not.toHaveBeenCalled();
    await jest.advanceTimersByTimeAsync(1);
    expect(runOnce).toHaveBeenCalledTimes(1);
    expect(runOnce).toHaveBeenCalledWith(
      new Date(startedAt.getTime() + 60_000),
      36,
    );
  });

  it('leaves scanning disabled when webhook delivery is unconfigured', async () => {
    worker = createWorker(new N8NWebhookClient(null));
    worker.onApplicationBootstrap();
    await jest.advanceTimersByTimeAsync(120_000);
    expect(runOnce).not.toHaveBeenCalled();
  });

  it('reports a failed scan and continues with the next scheduled scan', async () => {
    runOnce
      .mockRejectedValueOnce(new Error('Fictional database outage'))
      .mockResolvedValueOnce(2);
    worker.onApplicationBootstrap();
    await jest.advanceTimersByTimeAsync(120_000);
    expect(runOnce).toHaveBeenCalledTimes(2);
    expect(Logger.prototype.error).toHaveBeenCalledWith(
      'Overdue assessment scan failed',
    );
    expect(Logger.prototype.log).toHaveBeenCalledWith(
      'Queued 2 overdue assessment follow-ups',
    );
  });

  it('cancels a waiting scan on shutdown', async () => {
    worker.onApplicationBootstrap();
    await worker.onModuleDestroy();
    await jest.advanceTimersByTimeAsync(120_000);
    expect(runOnce).not.toHaveBeenCalled();
  });

  it('does not overlap active scans and waits for the active scan before shutting down', async () => {
    let finish!: (count: number) => void;
    runOnce.mockReturnValueOnce(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    worker.onApplicationBootstrap();
    await jest.advanceTimersByTimeAsync(180_000);
    expect(runOnce).toHaveBeenCalledTimes(1);

    const stopped = jest.fn();
    const shutdown = worker.onModuleDestroy().then(stopped);
    try {
      await jest.advanceTimersByTimeAsync(60_000);
      expect(stopped).not.toHaveBeenCalled();
    } finally {
      finish(0);
      await shutdown;
    }
    expect(stopped).toHaveBeenCalledTimes(1);
    await jest.advanceTimersByTimeAsync(120_000);
    expect(runOnce).toHaveBeenCalledTimes(1);
  });
});

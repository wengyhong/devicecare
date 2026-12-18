import 'reflect-metadata';
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  jest,
} from '@jest/globals';
import { BadRequestException } from '@nestjs/common';
import { OutboxDispatcherService } from '../src/automation/outbox-dispatcher.service.js';
import type { OutboxService } from '../src/automation/outbox.service.js';
import type { N8NWebhookClient } from '../src/automation/n8n-webhook-client.js';
import type { N8nDeliveryResult } from '../src/automation/n8n-delivery-result.js';
import type { PrismaService } from '../src/database/prisma.service.js';
import { OutboxStatus } from '../src/generated/prisma/client.js';
import type { OutboxEvent } from '../src/generated/prisma/client.js';

describe('Dispatch one outbox event', () => {
  const startedAt = new Date('2026-12-11T04:00:00Z');
  const completedAt = new Date('2026-12-11T04:00:02Z');
  const claimed: OutboxEvent & { leaseToken: string } = {
    id: '11111111-1111-4111-8111-111111111111',
    claimId: '22222222-2222-4222-8222-222222222222',
    eventType: 'claim.submitted',
    schemaVersion: 1,
    payload: { storeId: '33333333-3333-4333-8333-333333333333' },
    deduplicationKey: 'fictional-dispatch-unit',
    status: OutboxStatus.PROCESSING,
    occurredAt: startedAt,
    createdAt: startedAt,
    updatedAt: startedAt,
    attemptCount: 2,
    attemptLimit: 6,
    nextAttemptAt: startedAt,
    leaseToken: '44444444-4444-4444-8444-444444444444',
    leaseExpiresAt: new Date(startedAt.getTime() + 30_000),
    deliveredAt: null,
    lastError: null,
  };
  const processed: N8nDeliveryResult = {
    status: 'processed',
    httpStatus: 200,
    confirmation: {
      eventId: claimed.id,
      status: 'processed',
      notificationId: '55555555-5555-4555-8555-555555555555',
    },
  };
  const networkFailure: Extract<N8nDeliveryResult, { status: 'failed' }> = {
    status: 'failed',
    httpStatus: null,
    reason: 'network',
    retryable: true,
  };
  const isConfigured = jest.fn<N8NWebhookClient['isConfigured']>();
  const send = jest.fn<N8NWebhookClient['send']>();
  const service = new OutboxDispatcherService(
    {} as PrismaService,
    {} as OutboxService,
    { isConfigured, send } as unknown as N8NWebhookClient,
  );
  const claim = jest.spyOn(service, 'claimNextEvent');
  const complete = jest.spyOn(service, 'completeDelivery');
  const fail = jest.spyOn(service, 'failDelivery');

  beforeEach(() => {
    jest.useFakeTimers();
    jest.setSystemTime(startedAt);
    isConfigured.mockReset().mockReturnValue(true);
    claim.mockReset().mockResolvedValue(claimed);
    complete.mockReset().mockResolvedValue(true);
    fail.mockReset().mockResolvedValue(true);
    send.mockReset().mockImplementation(async () => {
      jest.setSystemTime(completedAt);
      return processed;
    });
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('does no work when disabled', async () => {
    isConfigured.mockReturnValue(false);
    await expect(service.dispatchNext()).resolves.toEqual({
      status: 'disabled',
    });
    expect(claim).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
    expect(complete).not.toHaveBeenCalled();
    expect(fail).not.toHaveBeenCalled();
  });

  it('validates and dispatches a decision-recorded event through the existing leased delivery path', async () => {
    claim.mockResolvedValue({
      ...claimed,
      eventType: 'decision.recorded',
      payload: {
        storeId: '33333333-3333-4333-8333-333333333333',
        decisionId: '66666666-6666-4666-8666-666666666666',
        outcome: 'REPLACEMENT',
      },
    });
    await expect(service.dispatchNext()).resolves.toEqual({
      status: 'delivered',
      eventId: claimed.id,
    });
    expect(send).toHaveBeenCalledWith({
      eventId: claimed.id,
      type: 'decision.recorded',
      schemaVersion: 1,
      occurredAt: startedAt.toISOString(),
      data: {
        claimId: claimed.claimId,
        storeId: '33333333-3333-4333-8333-333333333333',
        decisionId: '66666666-6666-4666-8666-666666666666',
        outcome: 'REPLACEMENT',
      },
    });
    expect(complete).toHaveBeenCalledTimes(1);
  });

  it('permanently fails an invalid decision event without calling n8n', async () => {
    claim.mockResolvedValue({ ...claimed, eventType: 'decision.recorded' });
    await expect(service.dispatchNext()).resolves.toMatchObject({
      status: 'attempt_failed',
      reason: 'invalid_event',
    });
    expect(send).not.toHaveBeenCalled();
    expect(complete).not.toHaveBeenCalled();
  });

  it('returns idle without sending when no event was claimed', async () => {
    claim.mockResolvedValue(null);
    await expect(service.dispatchNext()).resolves.toEqual({ status: 'idle' });
    expect(send).not.toHaveBeenCalled();
    expect(complete).not.toHaveBeenCalled();
    expect(fail).not.toHaveBeenCalled();
  });

  it('sends the minimal validated event and persists success using a fresh time', async () => {
    await expect(service.dispatchNext()).resolves.toEqual({
      status: 'delivered',
      eventId: claimed.id,
    });
    expect(claim).toHaveBeenCalledWith(startedAt);
    expect(send).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledWith({
      eventId: claimed.id,
      type: 'claim.submitted',
      schemaVersion: 1,
      occurredAt: startedAt.toISOString(),
      data: {
        claimId: claimed.claimId,
        storeId: '33333333-3333-4333-8333-333333333333',
      },
    });
    expect(complete).toHaveBeenCalledWith(
      claimed.id,
      claimed.leaseToken,
      200,
      completedAt,
    );
    expect(fail).not.toHaveBeenCalled();
  });

  it('sends an overdue assessment with its deadline and marks it delivered after confirmation', async () => {
    const deadlineAt = '2026-12-11T03:59:00.000Z';
    const storeId = '33333333-3333-4333-8333-333333333333';
    claim.mockResolvedValue({
      ...claimed,
      eventType: 'assessment.overdue',
      payload: { storeId, deadlineAt },
    });

    await expect(service.dispatchNext()).resolves.toEqual({
      status: 'delivered',
      eventId: claimed.id,
    });
    expect(send).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledWith({
      eventId: claimed.id,
      type: 'assessment.overdue',
      schemaVersion: 1,
      occurredAt: startedAt.toISOString(),
      data: { claimId: claimed.claimId, storeId, deadlineAt },
    });
    expect(complete).toHaveBeenCalledWith(
      claimed.id,
      claimed.leaseToken,
      200,
      completedAt,
    );
    expect(fail).not.toHaveBeenCalled();
  });

  it('records a terminal invalid-event failure for an overdue event missing its deadline', async () => {
    claim.mockResolvedValue({ ...claimed, eventType: 'assessment.overdue' });

    await expect(service.dispatchNext()).resolves.toEqual({
      status: 'attempt_failed',
      eventId: claimed.id,
      reason: 'invalid_event',
    });
    expect(send).not.toHaveBeenCalled();
    expect(complete).not.toHaveBeenCalled();
    expect(fail).toHaveBeenCalledWith(
      claimed.id,
      claimed.leaseToken,
      claimed.attemptCount,
      claimed.attemptLimit,
      {
        status: 'failed',
        reason: 'invalid_event',
        retryable: false,
        httpStatus: null,
      },
      startedAt,
    );
  });

  it('does not send before the claim operation finishes', async () => {
    let release!: (value: OutboxEvent) => void;
    claim.mockReturnValue(
      new Promise((resolve) => {
        release = resolve;
      }),
    );
    const pending = service.dispatchNext();
    expect(send).not.toHaveBeenCalled();
    release(claimed);
    await expect(pending).resolves.toEqual({
      status: 'delivered',
      eventId: claimed.id,
    });
  });

  it.each([
    networkFailure,
    { ...networkFailure, reason: 'http_error' as const, httpStatus: 503 },
    {
      ...networkFailure,
      reason: 'invalid_confirmation' as const,
      httpStatus: 200,
      retryable: false,
    },
  ])(
    'preserves client failure $reason and its retry policy',
    async (result) => {
      send.mockImplementation(async () => {
        jest.setSystemTime(completedAt);
        return result;
      });
      await expect(service.dispatchNext()).resolves.toEqual({
        status: 'attempt_failed',
        eventId: claimed.id,
        reason: result.reason,
      });
      expect(fail).toHaveBeenCalledWith(
        claimed.id,
        claimed.leaseToken,
        claimed.attemptCount,
        claimed.attemptLimit,
        result,
        completedAt,
      );
      expect(complete).not.toHaveBeenCalled();
    },
  );

  it('reports lost ownership when success could not be saved', async () => {
    complete.mockResolvedValue(false);
    await expect(service.dispatchNext()).resolves.toEqual({
      status: 'lease_lost',
      eventId: claimed.id,
    });
    expect(fail).not.toHaveBeenCalled();
  });

  it('reports lost ownership when failure could not be saved', async () => {
    send.mockResolvedValue(networkFailure);
    fail.mockResolvedValue(false);
    await expect(service.dispatchNext()).resolves.toEqual({
      status: 'lease_lost',
      eventId: claimed.id,
    });
  });

  it.each([
    { payload: {} },
    { schemaVersion: 2 },
    { eventType: 'unknown.event' },
  ])('records invalid stored event %# without sending', async (overrides) => {
    claim.mockResolvedValue({ ...claimed, ...overrides });
    await expect(service.dispatchNext()).resolves.toEqual({
      status: 'attempt_failed',
      eventId: claimed.id,
      reason: 'invalid_event',
    });
    expect(send).not.toHaveBeenCalled();
    expect(complete).not.toHaveBeenCalled();
    expect(fail).toHaveBeenCalledWith(
      claimed.id,
      claimed.leaseToken,
      claimed.attemptCount,
      claimed.attemptLimit,
      {
        status: 'failed',
        reason: 'invalid_event',
        retryable: false,
        httpStatus: null,
      },
      startedAt,
    );
  });

  it('reports lost ownership if invalid-event failure cannot be saved', async () => {
    claim.mockResolvedValue({ ...claimed, payload: {} });
    fail.mockResolvedValue(false);
    await expect(service.dispatchNext()).resolves.toEqual({
      status: 'lease_lost',
      eventId: claimed.id,
    });
    expect(send).not.toHaveBeenCalled();
  });

  it('rejects a processing event with no token before sending', async () => {
    claim.mockResolvedValue({ ...claimed, leaseToken: null });
    await expect(service.dispatchNext()).rejects.toThrow(
      'Processing event has no lease token',
    );
    expect(send).not.toHaveBeenCalled();
    expect(fail).not.toHaveBeenCalled();
  });

  it('propagates unexpected conversion errors', async () => {
    claim.mockResolvedValue({ ...claimed, occurredAt: new Date('invalid') });
    await expect(service.dispatchNext()).rejects.toBeInstanceOf(RangeError);
    expect(send).not.toHaveBeenCalled();
    expect(fail).not.toHaveBeenCalled();
  });

  it('propagates claim failure without sending', async () => {
    const failure = new Error('Fictional claim commit failure');
    claim.mockRejectedValue(failure);
    await expect(service.dispatchNext()).rejects.toBe(failure);
    expect(send).not.toHaveBeenCalled();
  });

  it('does not classify an unexpected transport exception as invalid event data', async () => {
    const failure = new BadRequestException('Fictional transport exception');
    send.mockRejectedValue(failure);
    await expect(service.dispatchNext()).rejects.toBe(failure);
    expect(fail).not.toHaveBeenCalled();
  });

  it('does not classify a persistence exception as invalid event data', async () => {
    const failure = new BadRequestException('Fictional completion exception');
    complete.mockRejectedValue(failure);
    await expect(service.dispatchNext()).rejects.toBe(failure);
    expect(fail).not.toHaveBeenCalled();
  });

  it('propagates failure persistence errors', async () => {
    const failure = new Error('Fictional failure persistence error');
    send.mockResolvedValue(networkFailure);
    fail.mockRejectedValue(failure);
    await expect(service.dispatchNext()).rejects.toBe(failure);
  });

  it('propagates invalid-event persistence errors', async () => {
    const failure = new Error('Fictional invalid event persistence error');
    claim.mockResolvedValue({ ...claimed, payload: {} });
    fail.mockRejectedValue(failure);
    await expect(service.dispatchNext()).rejects.toBe(failure);
    expect(send).not.toHaveBeenCalled();
  });

  it('rejects unexpected disabled delivery after claiming without reporting success', async () => {
    send.mockResolvedValue({ status: 'disabled' });
    await expect(service.dispatchNext()).rejects.toThrow(
      'Delivery was disabled after an event was claimed',
    );
    expect(complete).not.toHaveBeenCalled();
    expect(fail).not.toHaveBeenCalled();
  });
});

import 'reflect-metadata';
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  jest,
} from '@jest/globals';
import { N8NWebhookClient } from '../src/automation/n8n-webhook-client.js';
import { DEFAULT_DELIVERY_POLICY } from '../src/automation/automation-policy.js';
import type { ClaimSubmittedEvent } from '../src/automation/claim-submitted-event.schema.js';

describe('n8n webhook client', () => {
  const configuration = {
    webhookUrl: 'http://localhost:5678/webhook/fictional-claim',
    webhookSecret: 'fictional-outgoing-secret',
  };
  const event: ClaimSubmittedEvent = {
    eventId: '11111111-1111-4111-8111-111111111111',
    type: 'claim.submitted',
    schemaVersion: 1,
    occurredAt: '2026-12-11T04:00:00.000Z',
    data: {
      claimId: '22222222-2222-4222-8222-222222222222',
      storeId: '33333333-3333-4333-8333-333333333333',
    },
  };
  const confirmation = {
    eventId: event.eventId,
    status: 'processed',
    notificationId: '44444444-4444-4444-8444-444444444444',
  };
  const client = new N8NWebhookClient(configuration);
  let controller: AbortController;

  beforeEach(() => {
    controller = new AbortController();
    jest.spyOn(AbortSignal, 'timeout').mockReturnValue(controller.signal);
    jest
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(Response.json(confirmation));
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it.each([
    { settings: null, expected: false },
    { settings: configuration, expected: true },
  ])(
    'reports configured=$expected without contacting n8n',
    ({ settings, expected }) => {
      expect(new N8NWebhookClient(settings).isConfigured()).toBe(expected);
      expect(fetch).not.toHaveBeenCalled();
      expect(AbortSignal.timeout).not.toHaveBeenCalled();
    },
  );

  it('does not send or create a timeout when delivery is disabled', async () => {
    await expect(new N8NWebhookClient(null).send(event)).resolves.toEqual({
      status: 'disabled',
    });
    expect(fetch).not.toHaveBeenCalled();
    expect(AbortSignal.timeout).not.toHaveBeenCalled();
  });

  it('posts the event with bearer authentication, JSON, timeout and redirects disabled', async () => {
    await expect(client.send(event)).resolves.toEqual({
      status: 'processed',
      httpStatus: 200,
      confirmation,
    });
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch).toHaveBeenCalledWith(configuration.webhookUrl, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${configuration.webhookSecret}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(event),
      signal: controller.signal,
      redirect: 'error',
    });
    expect(AbortSignal.timeout).toHaveBeenCalledWith(
      DEFAULT_DELIVERY_POLICY.timeoutMs,
    );
  });

  it('preserves the event ID across repeated sends', async () => {
    jest
      .mocked(fetch)
      .mockImplementation(async () => Response.json(confirmation));
    await client.send(event);
    await client.send(event);
    expect(
      jest.mocked(fetch).mock.calls.map(([, options]) => options?.body),
    ).toEqual([JSON.stringify(event), JSON.stringify(event)]);
  });

  it.each([
    { httpStatus: 401, retryable: false },
    { httpStatus: 408, retryable: true },
    { httpStatus: 429, retryable: true },
    { httpStatus: 503, retryable: true },
  ])(
    'classifies HTTP $httpStatus and cancels its unread body',
    async ({ httpStatus, retryable }) => {
      const response = new Response('Fictional private provider details', {
        status: httpStatus,
      });
      const cancel = jest.spyOn(response.body!, 'cancel');
      const json = jest.spyOn(response, 'json');
      jest.mocked(fetch).mockResolvedValue(response);
      await expect(client.send(event)).resolves.toEqual({
        status: 'failed',
        httpStatus,
        reason: 'http_error',
        retryable,
      });
      expect(cancel).toHaveBeenCalledTimes(1);
      expect(json).not.toHaveBeenCalled();
    },
  );

  it('handles an HTTP error with no response body', async () => {
    jest.mocked(fetch).mockResolvedValue(new Response(null, { status: 500 }));
    await expect(client.send(event)).resolves.toEqual({
      status: 'failed',
      httpStatus: 500,
      reason: 'http_error',
      retryable: true,
    });
  });

  it.each([
    { httpStatus: 200, text: 'not JSON' },
    { httpStatus: 204, text: '' },
    { httpStatus: 200, text: '{"status":"accepted"}' },
  ])(
    'rejects an unusable success response %#',
    async ({ httpStatus, text }) => {
      const response = new Response(null, { status: httpStatus });
      // Parse inside Jest's VM so SyntaxError shares the client's JavaScript realm.
      jest
        .spyOn(response, 'json')
        .mockImplementation(async () => JSON.parse(text) as unknown);
      jest.mocked(fetch).mockResolvedValue(response);
      await expect(client.send(event)).resolves.toEqual({
        status: 'failed',
        httpStatus: response.status,
        reason: 'invalid_confirmation',
        retryable: false,
      });
    },
  );

  it('rejects a confirmation for another event', async () => {
    jest.mocked(fetch).mockResolvedValue(
      Response.json({
        ...confirmation,
        eventId: event.data.claimId,
      }),
    );
    await expect(client.send(event)).resolves.toEqual({
      status: 'failed',
      httpStatus: 200,
      reason: 'event_mismatch',
      retryable: false,
    });
  });

  it('returns a controlled network failure without exposing error details', async () => {
    jest
      .mocked(fetch)
      .mockRejectedValue(
        new TypeError(`Connection failed: ${configuration.webhookSecret}`),
      );
    await expect(client.send(event)).resolves.toEqual({
      status: 'failed',
      httpStatus: null,
      reason: 'network',
      retryable: true,
    });
  });

  it('classifies an abort while waiting for response headers as a timeout', async () => {
    jest.mocked(fetch).mockImplementation(async () => {
      controller.abort();
      throw new DOMException('Fictional timeout details', 'TimeoutError');
    });
    await expect(client.send(event)).resolves.toEqual({
      status: 'failed',
      httpStatus: null,
      reason: 'timeout',
      retryable: true,
    });
  });

  it('keeps the received HTTP status if reading JSON times out', async () => {
    const response = Response.json(confirmation, { status: 201 });
    jest.spyOn(response, 'json').mockImplementation(async () => {
      controller.abort();
      throw new DOMException('Fictional timeout details', 'TimeoutError');
    });
    jest.mocked(fetch).mockResolvedValue(response);
    await expect(client.send(event)).resolves.toEqual({
      status: 'failed',
      httpStatus: 201,
      reason: 'timeout',
      retryable: true,
    });
  });

  it('handles a response stream failure after receiving headers', async () => {
    const response = Response.json(confirmation);
    jest
      .spyOn(response, 'json')
      .mockRejectedValue(new TypeError('Fictional broken stream'));
    jest.mocked(fetch).mockResolvedValue(response);
    await expect(client.send(event)).resolves.toEqual({
      status: 'failed',
      httpStatus: 200,
      reason: 'network',
      retryable: true,
    });
  });
});

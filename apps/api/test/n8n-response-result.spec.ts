import { describe, expect, it } from '@jest/globals';
import { getN8nResponseResult } from '../src/automation/n8n-response-result.js';

describe('n8n response interpretation', () => {
  const eventId = '11111111-1111-4111-8111-111111111111';
  const confirmation = {
    eventId,
    status: 'processed',
    notificationId: '22222222-2222-4222-8222-222222222222',
  };

  it.each([200, 201, 299])(
    'accepts matching confirmation with HTTP %s',
    (httpStatus) => {
      expect(getN8nResponseResult(eventId, httpStatus, confirmation)).toEqual({
        status: 'processed',
        httpStatus,
        confirmation,
      });
    },
  );

  it.each([
    { httpStatus: 100, retryable: false },
    { httpStatus: 301, retryable: false },
    { httpStatus: 400, retryable: false },
    { httpStatus: 401, retryable: false },
    { httpStatus: 403, retryable: false },
    { httpStatus: 404, retryable: false },
    { httpStatus: 408, retryable: true },
    { httpStatus: 429, retryable: true },
    { httpStatus: 500, retryable: true },
    { httpStatus: 503, retryable: true },
    { httpStatus: 599, retryable: true },
  ])(
    'classifies HTTP $httpStatus without interpreting the provider body',
    ({ httpStatus, retryable }) => {
      const body = new Proxy(
        {},
        {
          get() {
            throw new Error('Provider body must not be inspected');
          },
        },
      );
      expect(getN8nResponseResult(eventId, httpStatus, body)).toEqual({
        status: 'failed',
        httpStatus,
        reason: 'http_error',
        retryable,
      });
    },
  );

  it('rejects a non-success HTTP status even if the body claims successful processing', () => {
    expect(getN8nResponseResult(eventId, 503, confirmation)).toEqual({
      status: 'failed',
      httpStatus: 503,
      reason: 'http_error',
      retryable: true,
    });
  });

  it.each([
    null,
    undefined,
    [],
    'processed',
    {},
    { eventId },
    { ...confirmation, eventId: 'invalid' },
    { ...confirmation, notificationId: 'invalid' },
    { ...confirmation, status: 'accepted' },
    { ...confirmation, notes: 'Fictional private provider details' },
  ])(
    'rejects malformed confirmation %# with a controlled non-retryable result',
    (body) => {
      expect(getN8nResponseResult(eventId, 200, body)).toEqual({
        status: 'failed',
        httpStatus: 200,
        reason: 'invalid_confirmation',
        retryable: false,
      });
    },
  );

  it('rejects a 204 response without a confirmation body', () => {
    expect(getN8nResponseResult(eventId, 204, undefined)).toEqual({
      status: 'failed',
      httpStatus: 204,
      reason: 'invalid_confirmation',
      retryable: false,
    });
  });

  it('never acknowledges a different event with an otherwise valid confirmation', () => {
    expect(
      getN8nResponseResult(eventId, 200, {
        ...confirmation,
        eventId: '33333333-3333-4333-8333-333333333333',
      }),
    ).toEqual({
      status: 'failed',
      httpStatus: 200,
      reason: 'event_mismatch',
      retryable: false,
    });
  });

  it.each([99, 600, 200.5, NaN, Infinity])(
    'rejects invalid HTTP status %s',
    (status) => {
      expect(() => getN8nResponseResult(eventId, status, confirmation)).toThrow(
        RangeError,
      );
    },
  );
});

import { describe, expect, it } from '@jest/globals';
import { retryOutboxEventSchema } from '../src/automation/retry-outbox-event.schema.js';

describe('Manual retry request validation', () => {
  it.each([0, 1, 5, 6, 2_147_483_646])(
    'accepts expected count %s',
    (expectedAttemptCount) => {
      expect(retryOutboxEventSchema.parse({ expectedAttemptCount })).toEqual({
        expectedAttemptCount,
      });
    },
  );

  it.each([
    -1,
    1.5,
    2_147_483_647,
    Number.MAX_SAFE_INTEGER,
    '5',
    null,
    true,
    [],
    {},
    NaN,
    Infinity,
  ])('rejects invalid count %# without coercion', (expectedAttemptCount) => {
    expect(
      retryOutboxEventSchema.safeParse({ expectedAttemptCount }).success,
    ).toBe(false);
  });

  it.each([{}, null, undefined, [], 'invalid', 5])(
    'rejects a missing count or invalid request body %#',
    (body) => {
      expect(retryOutboxEventSchema.safeParse(body).success).toBe(false);
    },
  );

  it.each([
    { requestedById: 'fictional-staff-id' },
    { role: 'ADMIN' },
    { attemptLimit: 100 },
    { eventId: 'fictional-event-id' },
    { leaseToken: 'fictional-lease' },
    { createdAt: '2026-12-14T04:00:00Z' },
  ])('rejects additional server-owned fields %#', (extra) => {
    expect(
      retryOutboxEventSchema.safeParse({ expectedAttemptCount: 5, ...extra })
        .success,
    ).toBe(false);
  });
});

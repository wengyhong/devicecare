import type { Page } from '@playwright/test';
import { test, expect } from './helpers/auth-mock.js';

const event = {
  id: '11111111-1111-4111-8111-111111111111',
  claimId: '22222222-2222-4222-8222-222222222222',
  eventType: 'claim.submitted',
  status: 'FAILED',
  attemptCount: 5,
  lastError: 'network',
  createdAt: '2026-12-14T04:00:00.000Z',
  nextAttemptAt: '2026-12-14T04:01:00.000Z',
  deliveredAt: null,
};
const list = { items: [event], total: 1, page: 1, pageSize: 20 };

async function parse(
  page: Page,
  values: unknown[],
  kind: 'summary' | 'list' = 'summary',
) {
  await page.goto('/');
  return page.evaluate(
    async ({ values, kind }) => {
      const path = '/src/automation/outbox-event-list.ts';
      const { outboxEventSummarySchema, outboxEventListSchema } = await import(
        path
      );
      const schema =
        kind === 'summary' ? outboxEventSummarySchema : outboxEventListSchema;
      return values.map((value) => {
        const result = schema.safeParse(value);
        return result.success
          ? { success: true, data: result.data }
          : { success: false };
      });
    },
    { values, kind },
  );
}

test('accepts every status, zero attempts, and nullable error and delivery fields', async ({
  page,
}) => {
  const values = [
    ...['PENDING', 'PROCESSING', 'DELIVERED', 'FAILED'].map((status) => ({
      ...event,
      status,
    })),
    { ...event, status: 'PENDING', attemptCount: 0, lastError: null },
    {
      ...event,
      status: 'DELIVERED',
      lastError: null,
      deliveredAt: '2026-12-14T04:02:00.000Z',
    },
    { ...event, eventType: 'x'.repeat(100), lastError: 'x'.repeat(1000) },
  ];
  expect(await parse(page, values)).toEqual(
    values.map((data) => ({ success: true, data })),
  );
});

test('requires all event-summary fields', async ({ page }) => {
  const values = Object.keys(event).map((missing) =>
    Object.fromEntries(
      Object.entries(event).filter(([key]) => key !== missing),
    ),
  );
  expect(await parse(page, values)).toEqual(
    values.map(() => ({ success: false })),
  );
});

test('rejects malformed IDs, statuses, counts, errors and timestamps without coercion', async ({
  page,
}) => {
  const values = [
    null,
    [],
    'invalid',
    {},
    { ...event, id: 'invalid' },
    { ...event, claimId: 'invalid' },
    { ...event, status: 'failed' },
    { ...event, status: 'UNKNOWN' },
    { ...event, eventType: '' },
    { ...event, eventType: 'x'.repeat(101) },
    ...[-1, 1.5, '5', null].map((attemptCount) => ({ ...event, attemptCount })),
    { ...event, lastError: 123 },
    { ...event, lastError: 'x'.repeat(1001) },
    { ...event, createdAt: '2026-12-14' },
    { ...event, createdAt: '2026-02-30T04:00:00Z' },
    { ...event, nextAttemptAt: 'invalid' },
    { ...event, nextAttemptAt: null },
    { ...event, deliveredAt: '2026-12-14' },
    { ...event, deliveredAt: 123 },
  ];
  expect(await parse(page, values)).toEqual(
    values.map(() => ({ success: false })),
  );
});

test('strips internal fields from event summaries', async ({ page }) => {
  const value = {
    ...event,
    leaseToken: 'fictional-internal-token',
    leaseExpiresAt: event.nextAttemptAt,
    payload: { private: 'fictional data' },
    deduplicationKey: 'fictional-key',
  };
  expect(await parse(page, [value])).toEqual([{ success: true, data: event }]);
});

test('accepts empty pages and inclusive list limits with a larger total', async ({
  page,
}) => {
  const values = [
    { items: [], total: 0, page: 1, pageSize: 1 },
    { items: [], total: 5, page: 10, pageSize: 20 },
    {
      items: Array.from({ length: 100 }, () => event),
      total: 1000,
      page: 10_000,
      pageSize: 100,
    },
  ];
  expect(await parse(page, values, 'list')).toEqual(
    values.map((data) => ({ success: true, data })),
  );
});

test('requires list metadata and validates nested event summaries', async ({
  page,
}) => {
  const values = [
    ...Object.keys(list).map((missing) =>
      Object.fromEntries(
        Object.entries(list).filter(([key]) => key !== missing),
      ),
    ),
    { ...list, items: null },
    { ...list, items: [null] },
    { ...list, items: [{ ...event, claimId: 'invalid' }] },
    { ...list, items: Array.from({ length: 101 }, () => event) },
    null,
    [],
    'invalid',
  ];
  expect(await parse(page, values, 'list')).toEqual(
    values.map(() => ({ success: false })),
  );
});

test('rejects invalid list counts and pagination without coercion', async ({
  page,
}) => {
  const values = [
    ...[-1, 1.5, '1', null].map((total) => ({ ...list, total })),
    ...[0, -1, 1.5, 10_001, '1', null].map((page) => ({ ...list, page })),
    ...[0, -1, 1.5, 101, '20', null].map((pageSize) => ({ ...list, pageSize })),
  ];
  expect(await parse(page, values, 'list')).toEqual(
    values.map(() => ({ success: false })),
  );
});

test('strips unknown list metadata and nested internal event fields', async ({
  page,
}) => {
  const value = {
    ...list,
    debug: 'fictional internal detail',
    items: [{ ...event, payload: {}, leaseToken: 'fictional-token' }],
  };
  expect(await parse(page, [value], 'list')).toEqual([
    { success: true, data: list },
  ]);
});

import type { Page } from '@playwright/test';
import { test, expect } from './helpers/auth-mock.js';

const attempt = {
  id: '11111111-1111-4111-8111-111111111111',
  attemptNumber: 5,
  status: 'FAILED',
  startedAt: '2026-12-14T04:00:00.000Z',
  finishedAt: '2026-12-14T04:00:01.000Z',
  httpStatus: 503,
  error: 'http_error',
};
const response = {
  eventId: '22222222-2222-4222-8222-222222222222',
  total: 5,
  items: [attempt],
};

async function parse(
  page: Page,
  values: unknown[],
  kind: 'attempt' | 'response' = 'attempt',
) {
  await page.goto('/');
  return page.evaluate(
    async ({ values, kind }) => {
      const path = '/src/automation/outbox-event-attempts.ts';
      const { outboxDeliveryAttemptSchema, outboxEventAttemptsSchema } =
        await import(path);
      const schema =
        kind === 'attempt'
          ? outboxDeliveryAttemptSchema
          : outboxEventAttemptsSchema;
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

test('accepts all statuses, nullable fields and inclusive HTTP and error limits', async ({
  page,
}) => {
  const values = [
    ...['STARTED', 'SUCCEEDED', 'FAILED', 'LEASE_EXPIRED'].map((status) => ({
      ...attempt,
      status,
    })),
    {
      ...attempt,
      status: 'STARTED',
      finishedAt: null,
      httpStatus: null,
      error: null,
    },
    ...[100, 599].map((httpStatus) => ({
      ...attempt,
      httpStatus,
      error: 'x'.repeat(1000),
    })),
    { ...attempt, attemptNumber: 1, error: '' },
  ];
  expect(await parse(page, values)).toEqual(
    values.map((data) => ({ success: true, data })),
  );
});

test('requires every attempt field, including nullable fields', async ({
  page,
}) => {
  const values = Object.keys(attempt).map((missing) =>
    Object.fromEntries(
      Object.entries(attempt).filter(([key]) => key !== missing),
    ),
  );
  expect(await parse(page, values)).toEqual(
    values.map(() => ({ success: false })),
  );
});

test('rejects malformed attempts without coercion', async ({ page }) => {
  const values = [
    null,
    [],
    {},
    'invalid',
    { ...attempt, id: 'invalid' },
    ...[0, -1, 1.5, '5', null].map((attemptNumber) => ({
      ...attempt,
      attemptNumber,
    })),
    ...['failed', 'UNKNOWN', null].map((status) => ({ ...attempt, status })),
    ...['2026-12-14', '2026-02-30T04:00:00Z', null, 123].map((startedAt) => ({
      ...attempt,
      startedAt,
    })),
    ...['invalid', 123].map((finishedAt) => ({ ...attempt, finishedAt })),
    ...[99, 600, 200.5, '200'].map((httpStatus) => ({
      ...attempt,
      httpStatus,
    })),
    { ...attempt, error: 123 },
    { ...attempt, error: 'x'.repeat(1001) },
  ];
  expect(await parse(page, values)).toEqual(
    values.map(() => ({ success: false })),
  );
});

test('accepts no attempts and up to 20 recent attempts with a larger lifetime total', async ({
  page,
}) => {
  const values = [
    { ...response, total: 0, items: [] },
    {
      ...response,
      total: 25,
      items: Array.from({ length: 20 }, () => attempt),
    },
  ];
  expect(await parse(page, values, 'response')).toEqual(
    values.map((data) => ({ success: true, data })),
  );
});

test('rejects missing response fields, invalid totals and invalid nested attempts', async ({
  page,
}) => {
  const values = [
    null,
    [],
    'invalid',
    ...Object.keys(response).map((missing) =>
      Object.fromEntries(
        Object.entries(response).filter(([key]) => key !== missing),
      ),
    ),
    { ...response, eventId: 'invalid' },
    ...[-1, 1.5, '5', null].map((total) => ({ ...response, total })),
    { ...response, items: null },
    { ...response, items: [null] },
    { ...response, items: [{ ...attempt, status: 'UNKNOWN' }] },
    { ...response, items: Array.from({ length: 21 }, () => attempt) },
  ];
  expect(await parse(page, values, 'response')).toEqual(
    values.map(() => ({ success: false })),
  );
});

test('strips internal metadata at both response levels', async ({ page }) => {
  const value = {
    ...response,
    payload: { fictional: true },
    items: [
      {
        ...attempt,
        leaseToken: 'fictional-private-token',
        eventId: response.eventId,
      },
    ],
  };
  expect(await parse(page, [value], 'response')).toEqual([
    { success: true, data: response },
  ]);
});

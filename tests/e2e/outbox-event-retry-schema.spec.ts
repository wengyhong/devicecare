import type { Page } from '@playwright/test';
import { test, expect } from './helpers/auth-mock.js';

const response = {
  eventId: '11111111-1111-4111-8111-111111111111',
  status: 'PENDING',
  attemptCount: 5,
  attemptLimit: 6,
};

async function parse(page: Page, values: unknown[]) {
  await page.goto('/');
  return page.evaluate(async (values) => {
    const path = '/src/automation/outbox-event-retry.ts';
    const { outboxEventRetrySchema } = await import(path);
    return values.map((value) => {
      const result = outboxEventRetrySchema.safeParse(value);
      return result.success
        ? { success: true, data: result.data }
        : {
            success: false,
            paths: result.error.issues.map(
              (issue: { path: PropertyKey[] }) => issue.path,
            ),
          };
    });
  }, values);
}

test('accepts exactly one additional allowance including an early failure and zero count', async ({
  page,
}) => {
  const values = [0, 2, 5, 6, 2_147_483_646].map((attemptCount) => ({
    ...response,
    attemptCount,
    attemptLimit: attemptCount + 1,
  }));
  expect(await parse(page, values)).toEqual(
    values.map((data) => ({ success: true, data })),
  );
});

test('rejects every missing response field', async ({ page }) => {
  const values = Object.keys(response).map((missing) =>
    Object.fromEntries(
      Object.entries(response).filter(([key]) => key !== missing),
    ),
  );
  const results = await parse(page, values);
  expect(results.every((result) => !result.success)).toBe(true);
});

test('rejects invalid identifiers, statuses, numeric types and malformed bodies without coercion', async ({
  page,
}) => {
  const values = [
    null,
    [],
    {},
    'invalid',
    { ...response, eventId: 'invalid' },
    ...['FAILED', 'DELIVERED', 'PROCESSING', 'pending', null].map((status) => ({
      ...response,
      status,
    })),
    ...[-1, 1.5, '5', null, true].map((attemptCount) => ({
      ...response,
      attemptCount,
    })),
    ...[0, -1, 6.5, '6', null].map((attemptLimit) => ({
      ...response,
      attemptLimit,
    })),
  ];
  const results = await parse(page, values);
  expect(results.every((result) => !result.success)).toBe(true);
});

test('rejects unchanged, smaller and excessive allowances with an attemptLimit issue', async ({
  page,
}) => {
  const values = [4, 5, 7, 100].map((attemptLimit) => ({
    ...response,
    attemptLimit,
  }));
  expect(await parse(page, values)).toEqual(
    values.map(() => ({ success: false, paths: [['attemptLimit']] })),
  );
});

test('strips internal metadata from a successful acknowledgement', async ({
  page,
}) => {
  expect(
    await parse(page, [
      {
        ...response,
        requestedById: 'fictional-private-id',
        leaseToken: 'fictional-private-token',
      },
    ]),
  ).toEqual([{ success: true, data: response }]);
});

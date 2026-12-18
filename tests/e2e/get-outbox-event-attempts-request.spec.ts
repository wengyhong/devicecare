import type { Page } from '@playwright/test';
import { test, expect } from './helpers/auth-mock.js';

const eventId = '11111111-1111-4111-8111-111111111111';
const endpoint = 'http://127.0.0.1:3002/api/automation/events/';
const attempt = {
  id: '22222222-2222-4222-8222-222222222222',
  attemptNumber: 5,
  status: 'FAILED',
  startedAt: '2026-12-14T04:00:00.000Z',
  finishedAt: '2026-12-14T04:00:01.000Z',
  httpStatus: 503,
  error: 'http_error',
};
const data = { eventId, total: 5, items: [attempt] };

async function fetchAttempts(page: Page, id = eventId, abort = false) {
  return page.evaluate(
    async ({ id, abort }) => {
      const path = '/src/automation/get-outbox-event-attempts.ts';
      const { getOutboxEventAttempts } = await import(path);
      const controller = new AbortController();
      if (abort) controller.abort();
      try {
        return {
          result: await getOutboxEventAttempts(
            id,
            'fictional-attempts-token',
            controller.signal,
          ),
        };
      } catch (error) {
        return {
          error: error instanceof Error ? error.name : 'Unknown error',
          message: error instanceof Error ? error.message : '',
        };
      }
    },
    { id, abort },
  );
}

test('requests one event with GET and the supplied Bearer token', async ({
  page,
}) => {
  const calls: { url: string; method: string; authorization?: string }[] = [];
  await page.route(`${endpoint}**`, (route) => {
    calls.push({
      url: route.request().url(),
      method: route.request().method(),
      authorization: route.request().headers().authorization,
    });
    return route.fulfill({ json: data });
  });
  await page.goto('/');
  expect(await fetchAttempts(page)).toEqual({
    result: { status: 'ready', data },
  });
  expect(calls).toEqual([
    {
      url: `${endpoint}${eventId}/attempts`,
      method: 'GET',
      authorization: 'Bearer fictional-attempts-token',
    },
  ]);
});

test('encodes the event ID as a single URL segment', async ({ page }) => {
  const id = 'fictional/id?scope=all#part';
  let url = '';
  await page.route(`${endpoint}**`, (route) => {
    url = route.request().url();
    return route.fulfill({ status: 400 });
  });
  await page.goto('/');
  expect(await fetchAttempts(page, id)).toEqual({
    result: { status: 'invalid' },
  });
  expect(url).toBe(`${endpoint}${encodeURIComponent(id)}/attempts`);
});

for (const [status, expected] of [
  [400, 'invalid'],
  [401, 'unauthenticated'],
  [403, 'forbidden'],
  [404, 'not_found'],
] as const) {
  test(`maps HTTP ${status} without parsing the error body`, async ({
    page,
  }) => {
    await page.route(`${endpoint}**`, (route) =>
      route.fulfill({ status, body: 'not JSON' }),
    );
    await page.goto('/');
    expect(await fetchAttempts(page)).toEqual({ result: { status: expected } });
  });
}

for (const status of [201, 429, 500, 503]) {
  test(`rejects HTTP ${status} without exposing details or retrying`, async ({
    page,
  }) => {
    let calls = 0;
    await page.route(`${endpoint}**`, (route) => {
      calls++;
      return route.fulfill({
        status,
        body: 'Fictional private provider details',
      });
    });
    await page.goto('/');
    expect(await fetchAttempts(page)).toEqual({
      error: 'Error',
      message: 'Unable to load delivery attempts. Please try again.',
    });
    expect(calls).toBe(1);
  });
}

test('accepts an empty attempt history', async ({ page }) => {
  const empty = { eventId, total: 0, items: [] };
  await page.route(`${endpoint}**`, (route) => route.fulfill({ json: empty }));
  await page.goto('/');
  expect(await fetchAttempts(page)).toEqual({
    result: { status: 'ready', data: empty },
  });
});

test('strips internal response metadata', async ({ page }) => {
  await page.route(`${endpoint}**`, (route) =>
    route.fulfill({
      json: {
        ...data,
        payload: {},
        items: [{ ...attempt, leaseToken: 'fictional-private-token' }],
      },
    }),
  );
  await page.goto('/');
  expect(await fetchAttempts(page)).toEqual({
    result: { status: 'ready', data },
  });
});

for (const [name, body] of [
  ['missing metadata', { items: [] }],
  ['invalid attempt', { ...data, items: [{ ...attempt, status: 'UNKNOWN' }] }],
  [
    'too many attempts',
    { ...data, items: Array.from({ length: 21 }, () => attempt) },
  ],
] as const) {
  test(`rejects successful JSON with ${name}`, async ({ page }) => {
    await page.route(`${endpoint}**`, (route) => route.fulfill({ json: body }));
    await page.goto('/');
    expect(await fetchAttempts(page)).toMatchObject({ error: 'ZodError' });
  });
}

test('propagates malformed JSON', async ({ page }) => {
  await page.route(`${endpoint}**`, (route) =>
    route.fulfill({ contentType: 'application/json', body: '{' }),
  );
  await page.goto('/');
  expect(await fetchAttempts(page)).toMatchObject({ error: 'SyntaxError' });
});

test('propagates network failure without retrying', async ({ page }) => {
  let calls = 0;
  await page.route(`${endpoint}**`, (route) => {
    calls++;
    return route.abort('failed');
  });
  await page.goto('/');
  expect(await fetchAttempts(page)).toMatchObject({ error: 'TypeError' });
  expect(calls).toBe(1);
});

test('forwards a cancelled signal without sending a request', async ({
  page,
}) => {
  let calls = 0;
  await page.route(`${endpoint}**`, (route) => {
    calls++;
    return route.fulfill({ json: data });
  });
  await page.goto('/');
  expect(await fetchAttempts(page, eventId, true)).toMatchObject({
    error: 'AbortError',
  });
  expect(calls).toBe(0);
});

test('rejects invalid API configuration before requesting attempts', async ({
  page,
}) => {
  let calls = 0;
  await page.route('**/src/config.ts*', (route) =>
    route.fulfill({
      contentType: 'application/javascript',
      body: `export const apiConfiguration = { valid: false, message: 'Fictional invalid API configuration' }; export const authConfiguration = { valid: false, message: 'Fictional disabled Auth configuration' };`,
    }),
  );
  await page.route(`${endpoint}**`, (route) => {
    calls++;
    return route.fulfill({ json: data });
  });
  await page.goto('/');
  expect(await fetchAttempts(page)).toEqual({
    error: 'Error',
    message: 'Fictional invalid API configuration',
  });
  expect(calls).toBe(0);
});

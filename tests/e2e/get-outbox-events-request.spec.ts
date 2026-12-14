import type { Page } from '@playwright/test';
import { test, expect } from './helpers/auth-mock.js';

const endpoint = 'http://127.0.0.1:3002/api/automation/events';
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

async function fetchEvents(
  page: Page,
  query: { page: number; pageSize: number; status?: string } = {
    page: 1,
    pageSize: 20,
  },
  abort = false,
) {
  return page.evaluate(
    async ({ query, abort }) => {
      const path = '/src/automation/get-outbox-events.ts';
      const { getOutboxEvents } = await import(path);
      const controller = new AbortController();
      if (abort) controller.abort();
      try {
        return {
          result: await getOutboxEvents(
            query,
            'fictional-outbox-list-token',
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
    { query, abort },
  );
}

test('sends numeric pagination as query strings, omits absent status, and authenticates the GET', async ({
  page,
}) => {
  const calls: Array<{ url: string; method: string; authorization?: string }> =
    [];
  await page.route(`${endpoint}*`, (route) => {
    calls.push({
      url: route.request().url(),
      method: route.request().method(),
      authorization: route.request().headers().authorization,
    });
    return route.fulfill({ json: list });
  });
  await page.goto('/');
  expect(await fetchEvents(page)).toEqual({
    result: { status: 'ready', data: list },
  });
  expect(calls).toHaveLength(1);
  expect(calls[0].method).toBe('GET');
  expect(calls[0].authorization).toBe('Bearer fictional-outbox-list-token');
  const url = new URL(calls[0].url);
  expect(url.origin + url.pathname).toBe(endpoint);
  expect([...url.searchParams.entries()]).toEqual([
    ['page', '1'],
    ['pageSize', '20'],
  ]);
});

for (const status of ['PENDING', 'PROCESSING', 'DELIVERED', 'FAILED']) {
  test(`encodes ${status} and forwards explicit pagination`, async ({
    page,
  }) => {
    const data = {
      ...list,
      page: 2,
      pageSize: 1,
      items: [{ ...event, status }],
    };
    let requestUrl = '';
    await page.route(`${endpoint}*`, (route) => {
      requestUrl = route.request().url();
      return route.fulfill({ json: data });
    });
    await page.goto('/');
    expect(await fetchEvents(page, { page: 2, pageSize: 1, status })).toEqual({
      result: { status: 'ready', data },
    });
    expect([...new URL(requestUrl).searchParams.entries()]).toEqual([
      ['page', '2'],
      ['pageSize', '1'],
      ['status', status],
    ]);
  });
}

test('preserves the total and pagination of an empty page', async ({
  page,
}) => {
  const data = { items: [], total: 5, page: 10, pageSize: 20 };
  await page.route(`${endpoint}*`, (route) => route.fulfill({ json: data }));
  await page.goto('/');
  expect(await fetchEvents(page, { page: 10, pageSize: 20 })).toEqual({
    result: { status: 'ready', data },
  });
});

for (const [status, expected] of [
  [400, 'invalid'],
  [401, 'unauthenticated'],
  [403, 'forbidden'],
] as const) {
  test(`maps HTTP ${status} to ${expected} without parsing the error body`, async ({
    page,
  }) => {
    await page.route(`${endpoint}*`, (route) =>
      route.fulfill({ status, body: 'not JSON' }),
    );
    await page.goto('/');
    expect(await fetchEvents(page)).toEqual({ result: { status: expected } });
  });
}

for (const status of [201, 404, 429, 500, 503]) {
  test(`rejects unexpected HTTP ${status} without retrying or exposing its body`, async ({
    page,
  }) => {
    let calls = 0;
    await page.route(`${endpoint}*`, (route) => {
      calls++;
      return route.fulfill({
        status,
        body: 'Fictional private provider details',
      });
    });
    await page.goto('/');
    expect(await fetchEvents(page)).toEqual({
      error: 'Error',
      message: 'Unable to load automation events. Please try again.',
    });
    expect(calls).toBe(1);
  });
}

for (const [name, body] of [
  ['missing metadata', { items: [] }],
  ['malformed event', { ...list, items: [{ ...event, claimId: 'invalid' }] }],
] as const) {
  test(`rejects a successful response with ${name}`, async ({ page }) => {
    await page.route(`${endpoint}*`, (route) => route.fulfill({ json: body }));
    await page.goto('/');
    expect(await fetchEvents(page)).toMatchObject({ error: 'ZodError' });
  });
}

test('returns parsed data with internal response fields stripped', async ({
  page,
}) => {
  await page.route(`${endpoint}*`, (route) =>
    route.fulfill({
      json: {
        ...list,
        internal: 'fictional metadata',
        items: [{ ...event, leaseToken: 'fictional-token', payload: {} }],
      },
    }),
  );
  await page.goto('/');
  expect(await fetchEvents(page)).toEqual({
    result: { status: 'ready', data: list },
  });
});

test('propagates invalid JSON in a successful response', async ({ page }) => {
  await page.route(`${endpoint}*`, (route) =>
    route.fulfill({ contentType: 'application/json', body: '{' }),
  );
  await page.goto('/');
  expect(await fetchEvents(page)).toMatchObject({ error: 'SyntaxError' });
});

test('propagates network failure without automatic retries', async ({
  page,
}) => {
  let calls = 0;
  await page.route(`${endpoint}*`, (route) => {
    calls++;
    return route.abort('failed');
  });
  await page.goto('/');
  expect(await fetchEvents(page)).toMatchObject({ error: 'TypeError' });
  expect(calls).toBe(1);
});

test('forwards an aborted signal without sending a request', async ({
  page,
}) => {
  let calls = 0;
  await page.route(`${endpoint}*`, (route) => {
    calls++;
    return route.fulfill({ json: list });
  });
  await page.goto('/');
  expect(
    await fetchEvents(page, { page: 1, pageSize: 20 }, true),
  ).toMatchObject({ error: 'AbortError' });
  expect(calls).toBe(0);
});

test('rejects invalid API configuration before requesting events', async ({
  page,
}) => {
  let calls = 0;
  await page.route('**/src/config.ts*', (route) =>
    route.fulfill({
      contentType: 'application/javascript',
      body: `export const apiConfiguration = { valid: false, message: 'Fictional invalid API configuration' }; export const authConfiguration = { valid: false, message: 'Fictional disabled Auth configuration' };`,
    }),
  );
  await page.route(`${endpoint}*`, (route) => {
    calls++;
    return route.fulfill({ json: list });
  });
  await page.goto('/');
  expect(await fetchEvents(page)).toEqual({
    error: 'Error',
    message: 'Fictional invalid API configuration',
  });
  expect(calls).toBe(0);
});

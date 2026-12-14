import type { Page } from '@playwright/test';
import { test, expect } from './helpers/auth-mock.js';

const eventId = '11111111-1111-4111-8111-111111111111';
const endpoint = 'http://127.0.0.1:3002/api/automation/events/';
const data = { eventId, status: 'PENDING', attemptCount: 5, attemptLimit: 6 };
const uncertainMessage =
  'Unable to confirm the retry. Refresh the event before trying again.';

async function retry(page: Page, id = eventId, count = 5, abort = false) {
  return page.evaluate(
    async ({ id, count, abort }) => {
      const path = '/src/automation/retry-outbox-event.ts';
      const { retryOutboxEvent } = await import(path);
      const controller = new AbortController();
      if (abort) controller.abort();
      try {
        return {
          result: await retryOutboxEvent(
            id,
            count,
            'fictional-retry-token',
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
    { id, count, abort },
  );
}

test('posts only the expected attempt count with JSON and the supplied Bearer token', async ({
  page,
}) => {
  const calls: {
    url: string;
    method: string;
    authorization?: string;
    contentType?: string;
    body: unknown;
  }[] = [];
  await page.route(`${endpoint}**/retry`, (route) => {
    calls.push({
      url: route.request().url(),
      method: route.request().method(),
      authorization: route.request().headers().authorization,
      contentType: route.request().headers()['content-type'],
      body: route.request().postDataJSON(),
    });
    return route.fulfill({ json: data });
  });
  await page.goto('/');
  expect(await retry(page)).toEqual({ result: { status: 'ready', data } });
  expect(calls).toEqual([
    {
      url: `${endpoint}${eventId}/retry`,
      method: 'POST',
      authorization: 'Bearer fictional-retry-token',
      contentType: 'application/json',
      body: { expectedAttemptCount: 5 },
    },
  ]);
});

test('encodes an event ID as a single path segment', async ({ page }) => {
  let url = '';
  const id = 'fictional/id?scope=all#part';
  await page.route(`${endpoint}**/retry`, (route) => {
    url = route.request().url();
    return route.fulfill({ status: 400 });
  });
  await page.goto('/');
  expect(await retry(page, id)).toEqual({ result: { status: 'invalid' } });
  expect(url).toBe(`${endpoint}${encodeURIComponent(id)}/retry`);
});

for (const [status, expected] of [
  [400, 'invalid'],
  [401, 'unauthenticated'],
  [403, 'forbidden'],
  [404, 'not_found'],
  [409, 'conflict'],
] as const) {
  test(`maps HTTP ${status} without parsing the error body`, async ({
    page,
  }) => {
    await page.route(`${endpoint}**/retry`, (route) =>
      route.fulfill({ status, body: 'not JSON' }),
    );
    await page.goto('/');
    expect(await retry(page)).toEqual({ result: { status: expected } });
  });
}

for (const status of [201, 429, 500, 503]) {
  test(`rejects HTTP ${status} without retrying or exposing details`, async ({
    page,
  }) => {
    let calls = 0;
    await page.route(`${endpoint}**/retry`, (route) => {
      calls++;
      return route.fulfill({ status, body: 'Fictional private error details' });
    });
    await page.goto('/');
    expect(await retry(page)).toEqual({
      error: 'Error',
      message: uncertainMessage,
    });
    expect(calls).toBe(1);
  });
}

for (const [name, acknowledgement] of [
  ['wrong event', { ...data, eventId: '22222222-2222-4222-8222-222222222222' }],
  ['wrong count', { ...data, attemptCount: 6, attemptLimit: 7 }],
] as const) {
  test(`rejects a structurally valid acknowledgement for the ${name}`, async ({
    page,
  }) => {
    await page.route(`${endpoint}**/retry`, (route) =>
      route.fulfill({ json: acknowledgement }),
    );
    await page.goto('/');
    expect(await retry(page)).toEqual({
      error: 'Error',
      message: uncertainMessage,
    });
  });
}

for (const body of [
  { ...data, status: 'DELIVERED' },
  { ...data, attemptLimit: 7 },
  { eventId },
]) {
  test(`rejects malformed successful acknowledgement ${JSON.stringify(body)}`, async ({
    page,
  }) => {
    await page.route(`${endpoint}**/retry`, (route) =>
      route.fulfill({ json: body }),
    );
    await page.goto('/');
    expect(await retry(page)).toMatchObject({ error: 'ZodError' });
  });
}

test('accepts an early-failure retry and strips internal fields', async ({
  page,
}) => {
  const early = { ...data, attemptCount: 2, attemptLimit: 3 };
  await page.route(`${endpoint}**/retry`, (route) =>
    route.fulfill({
      json: { ...early, leaseToken: 'fictional-private-token' },
    }),
  );
  await page.goto('/');
  expect(await retry(page, eventId, 2)).toEqual({
    result: { status: 'ready', data: early },
  });
});

test('propagates malformed JSON without automatically repeating the POST', async ({
  page,
}) => {
  let calls = 0;
  await page.route(`${endpoint}**/retry`, (route) => {
    calls++;
    return route.fulfill({ contentType: 'application/json', body: '{' });
  });
  await page.goto('/');
  expect(await retry(page)).toMatchObject({ error: 'SyntaxError' });
  expect(calls).toBe(1);
});

test('propagates network failure without automatically repeating the POST', async ({
  page,
}) => {
  let calls = 0;
  await page.route(`${endpoint}**/retry`, (route) => {
    calls++;
    return route.abort('failed');
  });
  await page.goto('/');
  expect(await retry(page)).toMatchObject({ error: 'TypeError' });
  expect(calls).toBe(1);
});

test('forwards an aborted signal without sending a request', async ({
  page,
}) => {
  let calls = 0;
  await page.route(`${endpoint}**/retry`, (route) => {
    calls++;
    return route.fulfill({ json: data });
  });
  await page.goto('/');
  expect(await retry(page, eventId, 5, true)).toMatchObject({
    error: 'AbortError',
  });
  expect(calls).toBe(0);
});

test('rejects invalid configuration before sending a request', async ({
  page,
}) => {
  let calls = 0;
  await page.route('**/src/config.ts*', (route) =>
    route.fulfill({
      contentType: 'application/javascript',
      body: `export const apiConfiguration = { valid: false, message: 'Fictional invalid API configuration' }; export const authConfiguration = { valid: false, message: 'Fictional disabled Auth configuration' };`,
    }),
  );
  await page.route(`${endpoint}**/retry`, (route) => {
    calls++;
    return route.fulfill({ json: data });
  });
  await page.goto('/');
  expect(await retry(page)).toEqual({
    error: 'Error',
    message: 'Fictional invalid API configuration',
  });
  expect(calls).toBe(0);
});

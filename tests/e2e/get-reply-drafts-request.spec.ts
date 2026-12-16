import type { Page } from '@playwright/test';
import { test, expect } from './helpers/auth-mock.js';

const claimId = '11111111-1111-4111-8111-111111111111';
const endpoint = 'http://127.0.0.1:3002/api/claims/';
const draft = {
  id: '22222222-2222-4222-8222-222222222222',
  claimId,
  generatedById: '33333333-3333-4333-8333-333333333333',
  reviewedById: null,
  subject: 'Fictional update',
  body: 'Your claim awaits assessment.',
  references: [{ source: 'claim', field: 'status' }],
  reviewStatus: 'PENDING_REVIEW',
  claimVersion: 1,
  version: 1,
  mode: 'mock',
  providerModel: null,
  promptVersion: 'reply-draft-v3',
  policyVersion: 'devicecare-sample-v1',
  reviewedAt: null,
  createdAt: '2026-12-16T00:00:00.000Z',
  updatedAt: '2026-12-16T00:00:00.000Z',
  isOutdated: false,
};

async function load(page: Page, id = claimId, abort = false) {
  return page.evaluate(
    async ({ id, abort }) => {
      const path = '/src/ai/get-reply-drafts.ts';
      const { getReplyDrafts } = await import(path);
      const controller = new AbortController();
      if (abort) controller.abort();
      try {
        return {
          result: await getReplyDrafts(
            id,
            'fictional-draft-token',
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

test('gets saved drafts using the bearer token without a request body', async ({
  page,
}) => {
  const calls: {
    url: string;
    method: string;
    authorization?: string;
    body: string | null;
  }[] = [];
  await page.route(`${endpoint}**/reply-drafts`, (route) => {
    const request = route.request();
    calls.push({
      url: request.url(),
      method: request.method(),
      authorization: request.headers().authorization,
      body: request.postData(),
    });
    return route.fulfill({ json: [draft] });
  });
  await page.goto('/');
  expect(await load(page)).toEqual({
    result: { status: 'ready', data: [draft] },
  });
  expect(calls).toEqual([
    {
      url: `${endpoint}${claimId}/reply-drafts`,
      method: 'GET',
      authorization: 'Bearer fictional-draft-token',
      body: null,
    },
  ]);
});

test('accepts an empty draft list', async ({ page }) => {
  await page.route(`${endpoint}**/reply-drafts`, (route) =>
    route.fulfill({ json: [] }),
  );
  await page.goto('/');
  expect(await load(page)).toEqual({ result: { status: 'ready', data: [] } });
});

test('encodes the claim ID as one URL segment', async ({ page }) => {
  const id = 'fictional/id?scope=all#part';
  let url = '';
  await page.route(`${endpoint}**/reply-drafts`, (route) => {
    url = route.request().url();
    return route.fulfill({ status: 400 });
  });
  await page.goto('/');
  await load(page, id);
  expect(url).toBe(`${endpoint}${encodeURIComponent(id)}/reply-drafts`);
});

for (const [status, expected] of [
  [400, 'invalid'],
  [401, 'unauthenticated'],
  [403, 'forbidden'],
  [404, 'not_found'],
] as const) {
  test(`maps HTTP ${status} without parsing an error body`, async ({
    page,
  }) => {
    await page.route(`${endpoint}**/reply-drafts`, (route) =>
      route.fulfill({ status, body: 'not JSON' }),
    );
    await page.goto('/');
    expect(await load(page)).toEqual({ result: { status: expected } });
  });
}

test('handles unexpected HTTP failures without retries or private response details', async ({
  page,
}) => {
  let calls = 0;
  await page.route(`${endpoint}**/reply-drafts`, (route) => {
    calls++;
    return route.fulfill({
      status: 503,
      body: 'Fictional private server details',
    });
  });
  await page.goto('/');
  expect(await load(page)).toEqual({
    error: 'Error',
    message: 'Unable to load reply drafts. Please try again.',
  });
  expect(calls).toBe(1);
});

test('rejects invalid successful response data', async ({ page }) => {
  await page.route(`${endpoint}**/reply-drafts`, (route) =>
    route.fulfill({ json: [{ ...draft, isOutdated: 'false' }] }),
  );
  await page.goto('/');
  expect(await load(page)).toMatchObject({ error: 'ZodError' });
});

test('propagates malformed JSON', async ({ page }) => {
  await page.route(`${endpoint}**/reply-drafts`, (route) =>
    route.fulfill({ contentType: 'application/json', body: 'not JSON' }),
  );
  await page.goto('/');
  expect(await load(page)).toMatchObject({ error: 'SyntaxError' });
});

test('forwards a cancelled signal without sending a request', async ({
  page,
}) => {
  let calls = 0;
  await page.route(`${endpoint}**/reply-drafts`, (route) => {
    calls++;
    return route.fulfill({ json: [] });
  });
  await page.goto('/');
  expect(await load(page, claimId, true)).toMatchObject({
    error: 'AbortError',
  });
  expect(calls).toBe(0);
});

test('propagates network failures', async ({ page }) => {
  await page.route(`${endpoint}**/reply-drafts`, (route) =>
    route.abort('failed'),
  );
  await page.goto('/');
  expect(await load(page)).toMatchObject({ error: 'TypeError' });
});

test('rejects invalid API configuration before fetching', async ({ page }) => {
  await page.route('**/src/config.ts*', (route) =>
    route.fulfill({
      contentType: 'application/javascript',
      body: 'export const apiConfiguration = { valid: false, message: "Fictional invalid API configuration" }; export const authConfiguration = { valid: false, message: "Fictional disabled auth" };',
    }),
  );
  let calls = 0;
  await page.route(`${endpoint}**/reply-drafts`, (route) => {
    calls++;
    return route.fulfill({ json: [] });
  });
  await page.goto('/');
  expect(await load(page)).toEqual({
    error: 'Error',
    message: 'Fictional invalid API configuration',
  });
  expect(calls).toBe(0);
});

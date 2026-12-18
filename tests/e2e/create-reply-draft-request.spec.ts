import type { Page } from '@playwright/test';
import { test, expect } from './helpers/auth-mock.js';
import { fictionalReplyDraft as draft } from './fixtures/reply-draft-data.js';

const endpoint = 'http://127.0.0.1:3002/api/claims/';

async function create(page: Page, id = draft.claimId, abort = false) {
  return page.evaluate(
    async ({ id, abort }) => {
      const path = '/src/ai/create-reply-draft.ts';
      const { createReplyDraft } = await import(path);
      const controller = new AbortController();
      if (abort) controller.abort();
      try {
        return {
          result: await createReplyDraft(
            id,
            'fictional-create-token',
            'fictional-preview-token',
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

test('posts the selected preview token with bearer authentication and validates the saved response', async ({
  page,
}) => {
  const calls: {
    method: string;
    authorization?: string;
    body: string | null;
  }[] = [];
  await page.route(`${endpoint}**/reply-drafts`, (route) => {
    const request = route.request();
    calls.push({
      method: request.method(),
      authorization: request.headers().authorization,
      body: request.postData(),
    });
    return route.fulfill({ status: 201, json: draft });
  });
  await page.goto('/');
  expect(await create(page)).toEqual({
    result: { status: 'created', data: draft },
  });
  expect(calls).toEqual([
    {
      method: 'POST',
      authorization: 'Bearer fictional-create-token',
      body: JSON.stringify({ previewToken: 'fictional-preview-token' }),
    },
  ]);
});

test('encodes the claim ID as one segment', async ({ page }) => {
  const id = 'fictional/id?scope=all#part';
  let url = '';
  await page.route(`${endpoint}**/reply-drafts`, (route) => {
    url = route.request().url();
    return route.fulfill({ status: 400 });
  });
  await page.goto('/');
  await create(page, id);
  expect(url).toBe(`${endpoint}${encodeURIComponent(id)}/reply-drafts`);
});

for (const [status, expected] of [
  [400, 'invalid'],
  [401, 'unauthenticated'],
  [403, 'forbidden'],
  [404, 'not_found'],
  [409, 'conflict'],
] as const) {
  test(`maps HTTP ${status} without parsing its body`, async ({ page }) => {
    await page.route(`${endpoint}**/reply-drafts`, (route) =>
      route.fulfill({ status, body: 'not JSON' }),
    );
    await page.goto('/');
    expect(await create(page)).toEqual({ result: { status: expected } });
  });
}

test('does not retry unexpected HTTP failures or expose server details', async ({
  page,
}) => {
  let calls = 0;
  await page.route(`${endpoint}**/reply-drafts`, (route) => {
    calls++;
    return route.fulfill({
      status: 502,
      body: 'Fictional private provider details',
    });
  });
  await page.goto('/');
  expect(await create(page)).toEqual({
    error: 'Error',
    message: 'Unable to save the reply draft. Please try again.',
  });
  expect(calls).toBe(1);
});

test('rejects invalid content returned with 201', async ({ page }) => {
  await page.route(`${endpoint}**/reply-drafts`, (route) =>
    route.fulfill({ status: 201, json: { ...draft, subject: '' } }),
  );
  await page.goto('/');
  expect(await create(page)).toMatchObject({ error: 'ZodError' });
});

test('propagates malformed response JSON', async ({ page }) => {
  await page.route(`${endpoint}**/reply-drafts`, (route) =>
    route.fulfill({
      status: 201,
      contentType: 'application/json',
      body: 'not JSON',
    }),
  );
  await page.goto('/');
  expect(await create(page)).toMatchObject({ error: 'SyntaxError' });
});

test('propagates network failures without retrying the write', async ({
  page,
}) => {
  let calls = 0;
  await page.route(`${endpoint}**/reply-drafts`, (route) => {
    calls++;
    return route.abort('failed');
  });
  await page.goto('/');
  expect(await create(page)).toMatchObject({ error: 'TypeError' });
  expect(calls).toBe(1);
});

test('forwards pre-cancellation without sending a write', async ({ page }) => {
  let calls = 0;
  await page.route(`${endpoint}**/reply-drafts`, (route) => {
    calls++;
    return route.fulfill({ status: 201, json: draft });
  });
  await page.goto('/');
  expect(await create(page, draft.claimId, true)).toMatchObject({
    error: 'AbortError',
  });
  expect(calls).toBe(0);
});

test('rejects invalid API configuration before sending a write', async ({
  page,
}) => {
  await page.route('**/src/config.ts*', (route) =>
    route.fulfill({
      contentType: 'application/javascript',
      body: 'export const apiConfiguration = { valid: false, message: "Fictional invalid configuration" }; export const authConfiguration = { valid: false, message: "Fictional disabled Auth" };',
    }),
  );
  let calls = 0;
  await page.route(`${endpoint}**/reply-drafts`, (route) => {
    calls++;
    return route.fulfill({ status: 201, json: draft });
  });
  await page.goto('/');
  expect(await create(page)).toEqual({
    error: 'Error',
    message: 'Fictional invalid configuration',
  });
  expect(calls).toBe(0);
});

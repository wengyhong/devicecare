import type { Page } from '@playwright/test';
import { test, expect } from './helpers/auth-mock.js';

const claimId = '11111111-1111-4111-8111-111111111111';
const endpoint = 'http://127.0.0.1:3002/api/claims/';
const data = {
  mode: 'mock',
  summary: {
    overview: 'Mock summary.',
    keyEvents: [],
    outstandingAction: null,
  },
};

async function generate(page: Page, id = claimId, abort = false) {
  return page.evaluate(
    async ({ id, abort }) => {
      const path = '/src/ai/generate-claim-summary.ts';
      const { generateClaimSummary } = await import(path);
      const controller = new AbortController();
      if (abort) controller.abort();
      try {
        return {
          result: await generateClaimSummary(
            id,
            'fictional-summary-token',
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

test('posts to the selected claim with a Bearer token and no body', async ({
  page,
}) => {
  const calls: {
    url: string;
    method: string;
    authorization?: string;
    body: string | null;
  }[] = [];
  await page.route(`${endpoint}**/summary`, (route) => {
    const request = route.request();
    calls.push({
      url: request.url(),
      method: request.method(),
      authorization: request.headers().authorization,
      body: request.postData(),
    });
    return route.fulfill({ json: data });
  });
  await page.goto('/');
  expect(await generate(page)).toEqual({ result: { status: 'ready', data } });
  expect(calls).toEqual([
    {
      url: `${endpoint}${claimId}/summary`,
      method: 'POST',
      authorization: 'Bearer fictional-summary-token',
      body: null,
    },
  ]);
});

test('encodes the claim ID as one URL segment', async ({ page }) => {
  const id = 'fictional/id?scope=all#part';
  let url = '';
  await page.route(`${endpoint}**/summary`, (route) => {
    url = route.request().url();
    return route.fulfill({ status: 400 });
  });
  await page.goto('/');
  await generate(page, id);
  expect(url).toBe(`${endpoint}${encodeURIComponent(id)}/summary`);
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
    await page.route(`${endpoint}**/summary`, (route) =>
      route.fulfill({ status, body: 'not JSON' }),
    );
    await page.goto('/');
    expect(await generate(page)).toEqual({ result: { status: expected } });
  });
}

test('reports unexpected failures without repeating the request or exposing server details', async ({
  page,
}) => {
  let calls = 0;
  await page.route(`${endpoint}**/summary`, (route) => {
    calls++;
    return route.fulfill({
      status: 503,
      body: 'Fictional private provider details',
    });
  });
  await page.goto('/');
  expect(await generate(page)).toEqual({
    error: 'Error',
    message: 'Unable to generate the claim summary. Please try again.',
  });
  expect(calls).toBe(1);
});

test('validates a successful response', async ({ page }) => {
  await page.route(`${endpoint}**/summary`, (route) =>
    route.fulfill({
      json: { ...data, summary: { ...data.summary, overview: '' } },
    }),
  );
  await page.goto('/');
  expect(await generate(page)).toMatchObject({ error: 'ZodError' });
});

test('forwards a cancelled signal without sending a request', async ({
  page,
}) => {
  let calls = 0;
  await page.route(`${endpoint}**/summary`, (route) => {
    calls++;
    return route.fulfill({ json: data });
  });
  await page.goto('/');
  expect(await generate(page, claimId, true)).toMatchObject({
    error: 'AbortError',
  });
  expect(calls).toBe(0);
});

test('propagates network failure', async ({ page }) => {
  await page.route(`${endpoint}**/summary`, (route) => route.abort('failed'));
  await page.goto('/');
  expect(await generate(page)).toMatchObject({ error: 'TypeError' });
});

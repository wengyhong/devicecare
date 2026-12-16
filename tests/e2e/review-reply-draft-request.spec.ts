import type { Page } from '@playwright/test';
import { test, expect } from './helpers/auth-mock.js';
import { fictionalReplyDraft as draft } from './fixtures/reply-draft-data.js';

const endpoint = 'http://127.0.0.1:3002/api/claims/';
const reviewed = {
  ...draft,
  reviewStatus: 'REVIEWED',
  reviewedById: draft.generatedById,
  reviewedAt: '2026-12-16T02:00:00.000Z',
  version: 2,
};

async function review(
  page: Page,
  input: unknown = { expectedVersion: 1 },
  claimId = draft.claimId,
  draftId = draft.id,
  abort = false,
) {
  return page.evaluate(
    async ({ input, claimId, draftId, abort }) => {
      const path = '/src/ai/review-reply-draft.ts';
      const { reviewReplyDraft } = await import(path);
      const controller = new AbortController();
      if (abort) controller.abort();
      try {
        return {
          result: await reviewReplyDraft(
            claimId,
            draftId,
            input,
            'fictional-review-token',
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
    { input, claimId, draftId, abort },
  );
}

test('posts only the inspected version and validates the reviewed response', async ({
  page,
}) => {
  const calls: { method: string; authorization?: string; body: unknown }[] = [];
  await page.route(`${endpoint}**/reply-drafts/*/review`, (route) => {
    const request = route.request();
    calls.push({
      method: request.method(),
      authorization: request.headers().authorization,
      body: request.postDataJSON(),
    });
    return route.fulfill({ json: reviewed });
  });
  await page.goto('/');
  expect(await review(page)).toEqual({
    result: { status: 'reviewed', data: reviewed },
  });
  expect(calls).toEqual([
    {
      method: 'POST',
      authorization: 'Bearer fictional-review-token',
      body: { expectedVersion: 1 },
    },
  ]);
});

test('encodes both IDs in the review URL', async ({ page }) => {
  const claimId = 'fictional/claim?scope=all';
  const draftId = 'fictional/draft#part';
  let url = '';
  await page.route(`${endpoint}**/reply-drafts/*/review`, (route) => {
    url = route.request().url();
    return route.fulfill({ status: 400 });
  });
  await page.goto('/');
  await review(page, { expectedVersion: 1 }, claimId, draftId);
  expect(url).toBe(
    `${endpoint}${encodeURIComponent(claimId)}/reply-drafts/${encodeURIComponent(draftId)}/review`,
  );
});

for (const [status, expected] of [
  [400, 'invalid'],
  [401, 'unauthenticated'],
  [403, 'forbidden'],
  [404, 'not_found'],
  [409, 'conflict'],
] as const) {
  test(`maps review HTTP ${status} without parsing its body`, async ({
    page,
  }) => {
    await page.route(`${endpoint}**/reply-drafts/*/review`, (route) =>
      route.fulfill({ status, body: 'not JSON' }),
    );
    await page.goto('/');
    expect(await review(page)).toEqual({ result: { status: expected } });
  });
}

test('rejects invalid versions and client-supplied reviewer fields before fetching', async ({
  page,
}) => {
  let calls = 0;
  await page.route(`${endpoint}**/reply-drafts/*/review`, (route) => {
    calls++;
    return route.fulfill({ json: reviewed });
  });
  await page.goto('/');
  expect(await review(page, { expectedVersion: 0 })).toMatchObject({
    error: 'ZodError',
  });
  expect(
    await review(page, {
      expectedVersion: 1,
      reviewedById: draft.generatedById,
    }),
  ).toMatchObject({ error: 'ZodError' });
  expect(calls).toBe(0);
});

for (const invalid of [
  { reviewStatus: 'PENDING_REVIEW' },
  { reviewedById: null },
  { reviewedAt: null },
]) {
  test(`rejects an incomplete review response (${Object.keys(invalid)[0]})`, async ({
    page,
  }) => {
    await page.route(`${endpoint}**/reply-drafts/*/review`, (route) =>
      route.fulfill({ json: { ...reviewed, ...invalid } }),
    );
    await page.goto('/');
    expect(await review(page)).toMatchObject({ error: 'ZodError' });
  });
}

test('does not retry unexpected HTTP failures or expose their details', async ({
  page,
}) => {
  let calls = 0;
  await page.route(`${endpoint}**/reply-drafts/*/review`, (route) => {
    calls++;
    return route.fulfill({
      status: 503,
      body: 'Fictional sensitive server details',
    });
  });
  await page.goto('/');
  expect(await review(page)).toEqual({
    error: 'Error',
    message: 'Unable to record reply review. Please try again.',
  });
  expect(calls).toBe(1);
});

test('propagates malformed response JSON', async ({ page }) => {
  await page.route(`${endpoint}**/reply-drafts/*/review`, (route) =>
    route.fulfill({ contentType: 'application/json', body: 'not JSON' }),
  );
  await page.goto('/');
  expect(await review(page)).toMatchObject({ error: 'SyntaxError' });
});

test('propagates a lost response without retrying', async ({ page }) => {
  let calls = 0;
  await page.route(`${endpoint}**/reply-drafts/*/review`, (route) => {
    calls++;
    return route.abort('failed');
  });
  await page.goto('/');
  expect(await review(page)).toMatchObject({ error: 'TypeError' });
  expect(calls).toBe(1);
});

test('forwards cancellation before sending a review', async ({ page }) => {
  let calls = 0;
  await page.route(`${endpoint}**/reply-drafts/*/review`, (route) => {
    calls++;
    return route.fulfill({ json: reviewed });
  });
  await page.goto('/');
  expect(
    await review(page, { expectedVersion: 1 }, draft.claimId, draft.id, true),
  ).toMatchObject({ error: 'AbortError' });
  expect(calls).toBe(0);
});

test('rejects invalid API configuration before sending a review', async ({
  page,
}) => {
  await page.route('**/src/config.ts*', (route) =>
    route.fulfill({
      contentType: 'application/javascript',
      body: 'export const apiConfiguration = { valid: false, message: "Fictional invalid configuration" }; export const authConfiguration = { valid: false, message: "Fictional disabled Auth" };',
    }),
  );
  let calls = 0;
  await page.route(`${endpoint}**/reply-drafts/*/review`, (route) => {
    calls++;
    return route.fulfill({ json: reviewed });
  });
  await page.goto('/');
  expect(await review(page)).toEqual({
    error: 'Error',
    message: 'Fictional invalid configuration',
  });
  expect(calls).toBe(0);
});

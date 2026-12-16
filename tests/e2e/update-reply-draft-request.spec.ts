import type { Page } from '@playwright/test';
import { test, expect } from './helpers/auth-mock.js';
import { fictionalReplyDraft as draft } from './fixtures/reply-draft-data.js';

const endpoint = 'http://127.0.0.1:3002/api/claims/';
const input = {
  subject: ' Edited claim update ',
  body: ' Your claim awaits a decision. ',
  references: draft.references,
  expectedVersion: 1,
};
const updated = {
  ...draft,
  subject: 'Edited claim update',
  body: 'Your claim awaits a decision.',
  version: 2,
};

async function edit(
  page: Page,
  body: unknown = input,
  claimId = draft.claimId,
  draftId = draft.id,
  abort = false,
) {
  return page.evaluate(
    async ({ body, claimId, draftId, abort }) => {
      const path = '/src/ai/update-reply-draft.ts';
      const { updateReplyDraft } = await import(path);
      const controller = new AbortController();
      if (abort) controller.abort();
      try {
        return {
          result: await updateReplyDraft(
            claimId,
            draftId,
            body,
            'fictional-edit-token',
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
    { body, claimId, draftId, abort },
  );
}

test('patches complete trimmed content with the loaded version and bearer authentication', async ({
  page,
}) => {
  const calls: {
    method: string;
    authorization?: string;
    contentType?: string;
    body: unknown;
  }[] = [];
  await page.route(`${endpoint}**/reply-drafts/*`, (route) => {
    const request = route.request();
    calls.push({
      method: request.method(),
      authorization: request.headers().authorization,
      contentType: request.headers()['content-type'],
      body: request.postDataJSON(),
    });
    return route.fulfill({ json: updated });
  });
  await page.goto('/');
  expect(await edit(page)).toEqual({
    result: { status: 'updated', data: updated },
  });
  expect(calls).toEqual([
    {
      method: 'PATCH',
      authorization: 'Bearer fictional-edit-token',
      contentType: 'application/json',
      body: { ...input, subject: updated.subject, body: updated.body },
    },
  ]);
});

test('encodes both IDs as separate URL segments', async ({ page }) => {
  const claimId = 'fictional/claim?scope=all';
  const draftId = 'fictional/draft#part';
  let url = '';
  await page.route(`${endpoint}**/reply-drafts/*`, (route) => {
    url = route.request().url();
    return route.fulfill({ status: 400 });
  });
  await page.goto('/');
  await edit(page, input, claimId, draftId);
  expect(url).toBe(
    `${endpoint}${encodeURIComponent(claimId)}/reply-drafts/${encodeURIComponent(draftId)}`,
  );
});

for (const [status, expected] of [
  [400, 'invalid'],
  [401, 'unauthenticated'],
  [403, 'forbidden'],
  [404, 'not_found'],
  [409, 'conflict'],
] as const) {
  test(`maps edit HTTP ${status} without parsing an error body`, async ({
    page,
  }) => {
    await page.route(`${endpoint}**/reply-drafts/*`, (route) =>
      route.fulfill({ status, body: 'not JSON' }),
    );
    await page.goto('/');
    expect(await edit(page)).toEqual({ result: { status: expected } });
  });
}

test('validates edit input before sending a write', async ({ page }) => {
  let calls = 0;
  await page.route(`${endpoint}**/reply-drafts/*`, (route) => {
    calls++;
    return route.fulfill({ json: updated });
  });
  await page.goto('/');
  expect(await edit(page, { ...input, expectedVersion: 0 })).toMatchObject({
    error: 'ZodError',
  });
  expect(
    await edit(page, { ...input, reviewedById: draft.generatedById }),
  ).toMatchObject({ error: 'ZodError' });
  expect(calls).toBe(0);
});

test('rejects an invalid successful edit response', async ({ page }) => {
  await page.route(`${endpoint}**/reply-drafts/*`, (route) =>
    route.fulfill({ json: { ...updated, version: 0 } }),
  );
  await page.goto('/');
  expect(await edit(page)).toMatchObject({ error: 'ZodError' });
});

test('does not retry unexpected HTTP errors or expose server details', async ({
  page,
}) => {
  let calls = 0;
  await page.route(`${endpoint}**/reply-drafts/*`, (route) => {
    calls++;
    return route.fulfill({ status: 503, body: 'Fictional sensitive failure' });
  });
  await page.goto('/');
  expect(await edit(page)).toEqual({
    error: 'Error',
    message: 'Unable to save reply draft. Please try again.',
  });
  expect(calls).toBe(1);
});

test('propagates malformed JSON', async ({ page }) => {
  await page.route(`${endpoint}**/reply-drafts/*`, (route) =>
    route.fulfill({ contentType: 'application/json', body: 'not JSON' }),
  );
  await page.goto('/');
  expect(await edit(page)).toMatchObject({ error: 'SyntaxError' });
});

test('propagates network failures without retrying', async ({ page }) => {
  let calls = 0;
  await page.route(`${endpoint}**/reply-drafts/*`, (route) => {
    calls++;
    return route.abort('failed');
  });
  await page.goto('/');
  expect(await edit(page)).toMatchObject({ error: 'TypeError' });
  expect(calls).toBe(1);
});

test('forwards cancellation without sending a write', async ({ page }) => {
  let calls = 0;
  await page.route(`${endpoint}**/reply-drafts/*`, (route) => {
    calls++;
    return route.fulfill({ json: updated });
  });
  await page.goto('/');
  expect(await edit(page, input, draft.claimId, draft.id, true)).toMatchObject({
    error: 'AbortError',
  });
  expect(calls).toBe(0);
});

test('rejects invalid configuration before sending a write', async ({
  page,
}) => {
  await page.route('**/src/config.ts*', (route) =>
    route.fulfill({
      contentType: 'application/javascript',
      body: 'export const apiConfiguration = { valid: false, message: "Fictional invalid configuration" }; export const authConfiguration = { valid: false, message: "Fictional disabled Auth" };',
    }),
  );
  let calls = 0;
  await page.route(`${endpoint}**/reply-drafts/*`, (route) => {
    calls++;
    return route.fulfill({ json: updated });
  });
  await page.goto('/');
  expect(await edit(page)).toEqual({
    error: 'Error',
    message: 'Fictional invalid configuration',
  });
  expect(calls).toBe(0);
});

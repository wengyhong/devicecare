import type { Page, Route } from '@playwright/test';
import { test, expect } from './helpers/auth-mock.js';

const id = '11111111-1111-4111-8111-111111111111';
const input = {
  expectedVersion: 6,
  completionDetails: 'Fictional repair completed.\nDevice tested.',
};
const claim = {
  id,
  status: 'RESOLVED',
  version: 7,
  resolvedAt: '2026-12-04T04:00:00.123Z',
};
async function mockCompletion(
  page: Page,
  handler: (route: Route) => Promise<void> = (route) =>
    route.fulfill({ json: claim }),
) {
  const calls: {
    url: string;
    method: string;
    authorization: string | undefined;
    contentType: string | undefined;
    body: unknown;
  }[] = [];
  await page.route(
    (url) =>
      url.origin === 'http://127.0.0.1:3002' &&
      url.pathname.endsWith('/action/complete'),
    async (route) => {
      const request = route.request();
      calls.push({
        url: request.url(),
        method: request.method(),
        authorization: request.headers().authorization,
        contentType: request.headers()['content-type'],
        body: request.postDataJSON(),
      });
      await handler(route);
    },
  );
  return calls;
}
async function complete(page: Page, claimId = id, abort = false) {
  return page.evaluate(
    async ({ claimId, input, abort }) => {
      const path = '/src/claims/complete-action.ts';
      const { completeAction } = await import(path);
      const controller = new AbortController();
      if (abort) controller.abort();
      try {
        return {
          result: await completeAction(
            claimId,
            input,
            'fictional-completion-token',
            controller.signal,
          ),
        };
      } catch (error) {
        return { error: error instanceof Error ? error.name : 'Unknown error' };
      }
    },
    { claimId, input, abort },
  );
}

test('PATCHes completion details and the viewed version with bearer authentication', async ({
  page,
}) => {
  const calls = await mockCompletion(page);
  await page.goto('/');
  expect(await complete(page)).toEqual({
    result: { status: 'completed', claim },
  });
  expect(calls).toEqual([
    {
      url: `http://127.0.0.1:3002/api/claims/${id}/action/complete`,
      method: 'PATCH',
      authorization: 'Bearer fictional-completion-token',
      contentType: 'application/json',
      body: input,
    },
  ]);
});
test('encodes reserved characters in the claim ID as one path segment', async ({
  page,
}) => {
  const calls = await mockCompletion(page, (route) =>
    route.fulfill({ status: 400 }),
  );
  await page.goto('/');
  const claimId = 'claim/other?role=ADMIN#fragment';
  expect(await complete(page, claimId)).toEqual({
    result: { status: 'invalid' },
  });
  const url = new URL(calls[0].url);
  expect(url.pathname).toBe(
    `/api/claims/${encodeURIComponent(claimId)}/action/complete`,
  );
  expect(url.search).toBe('');
  expect(url.hash).toBe('');
});
for (const [status, expected] of [
  [400, 'invalid'],
  [401, 'unauthenticated'],
  [403, 'forbidden'],
  [404, 'not_found'],
  [409, 'conflict'],
] as const) {
  test(`maps ${status} without parsing the error body or retrying`, async ({
    page,
  }) => {
    const calls = await mockCompletion(page, (route) =>
      route.fulfill({ status, body: 'not JSON' }),
    );
    await page.goto('/');
    expect(await complete(page)).toEqual({ result: { status: expected } });
    expect(calls).toHaveLength(1);
  });
}
for (const status of [201, 204, 500, 503]) {
  test(`rejects unexpected ${status} without repeating the write`, async ({
    page,
  }) => {
    const calls = await mockCompletion(page, (route) =>
      route.fulfill({ status }),
    );
    await page.goto('/');
    expect(await complete(page)).toEqual({ error: 'Error' });
    expect(calls).toHaveLength(1);
  });
}
for (const { name, body } of [
  { name: 'invalid UUID', body: { ...claim, id: 'invalid' } },
  {
    name: 'unresolved status',
    body: { ...claim, status: 'ACTION_IN_PROGRESS' },
  },
  { name: 'missing version', body: { ...claim, version: undefined } },
  { name: 'null resolution', body: { ...claim, resolvedAt: null } },
  { name: 'invalid resolution', body: { ...claim, resolvedAt: 'invalid' } },
]) {
  test(`rejects ${name} without retrying`, async ({ page }) => {
    const calls = await mockCompletion(page, (route) =>
      route.fulfill({ json: body }),
    );
    await page.goto('/');
    expect(await complete(page)).toEqual({ error: 'ZodError' });
    expect(calls).toHaveLength(1);
  });
}
test('propagates invalid JSON without repeating the write', async ({
  page,
}) => {
  const calls = await mockCompletion(page, (route) =>
    route.fulfill({ contentType: 'application/json', body: '{' }),
  );
  await page.goto('/');
  expect(await complete(page)).toEqual({ error: 'SyntaxError' });
  expect(calls).toHaveLength(1);
});
test('propagates network failures without repeating the write', async ({
  page,
}) => {
  const calls = await mockCompletion(page, (route) => route.abort('failed'));
  await page.goto('/');
  expect(await complete(page)).toEqual({ error: 'TypeError' });
  expect(calls).toHaveLength(1);
});
test('passes an aborted signal through without sending a write', async ({
  page,
}) => {
  const calls = await mockCompletion(page);
  await page.goto('/');
  expect(await complete(page, id, true)).toEqual({ error: 'AbortError' });
  expect(calls).toHaveLength(0);
});
test('rejects invalid configuration before sending a write', async ({
  page,
}) => {
  const calls = await mockCompletion(page);
  await page.route('**/src/config.ts*', (route) =>
    route.fulfill({
      contentType: 'application/javascript',
      body: "export const apiConfiguration = { valid: false, message: 'Fictional invalid configuration' }; export const authConfiguration = { valid: false, message: 'Fictional disabled Auth' };",
    }),
  );
  await page.goto('/');
  expect(await complete(page)).toEqual({ error: 'Error' });
  expect(calls).toHaveLength(0);
});

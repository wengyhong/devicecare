import type { Page, Route } from '@playwright/test';
import { test, expect } from './helpers/auth-mock.js';

const id = '11111111-1111-4111-8111-111111111111';
const claim = {
  id,
  status: 'ASSESSMENT',
  version: 4,
  assignedAssessorId: '22222222-2222-4222-8222-222222222222',
};
async function mockStart(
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
      url.pathname.endsWith('/assessment/start'),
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
async function begin(page: Page, claimId = id) {
  return page.evaluate(async (claimId) => {
    const path = '/src/claims/begin-assessment.ts';
    const { beginAssessment } = await import(path);
    try {
      return {
        result: await beginAssessment(
          claimId,
          { expectedVersion: 3 },
          'fictional-assessment-token',
        ),
      };
    } catch (error) {
      return { error: error instanceof Error ? error.name : 'Unknown error' };
    }
  }, claimId);
}

test('PATCHes the selected claim with only the viewed version and bearer token', async ({
  page,
}) => {
  const calls = await mockStart(page);
  await page.goto('/');
  expect(await begin(page)).toEqual({ result: { status: 'started', claim } });
  expect(calls).toEqual([
    {
      url: `http://127.0.0.1:3002/api/claims/${id}/assessment/start`,
      method: 'PATCH',
      authorization: 'Bearer fictional-assessment-token',
      contentType: 'application/json',
      body: { expectedVersion: 3 },
    },
  ]);
});
test('encodes the claim ID as one path segment', async ({ page }) => {
  const calls = await mockStart(page, (route) =>
    route.fulfill({ status: 400 }),
  );
  await page.goto('/');
  const claimId = 'claim/other?role=ADMIN#fragment';
  expect(await begin(page, claimId)).toEqual({ result: { status: 'invalid' } });
  expect(new URL(calls[0].url).pathname).toBe(
    `/api/claims/${encodeURIComponent(claimId)}/assessment/start`,
  );
});
for (const [status, expected] of [
  [400, 'invalid'],
  [401, 'unauthenticated'],
  [403, 'forbidden'],
  [404, 'not_found'],
  [409, 'conflict'],
] as const) {
  test(`maps ${status} to ${expected} without parsing an error body or retrying`, async ({
    page,
  }) => {
    const calls = await mockStart(page, (route) =>
      route.fulfill({ status, body: 'not JSON' }),
    );
    await page.goto('/');
    expect(await begin(page)).toEqual({ result: { status: expected } });
    expect(calls).toHaveLength(1);
  });
}
for (const status of [201, 500, 503]) {
  test(`rejects unexpected ${status} without repeating the write`, async ({
    page,
  }) => {
    const calls = await mockStart(page, (route) => route.fulfill({ status }));
    await page.goto('/');
    expect(await begin(page)).toEqual({ error: 'Error' });
    expect(calls).toHaveLength(1);
  });
}
for (const { name, body } of [
  { name: 'array response', body: [] },
  { name: 'invalid claim UUID', body: { ...claim, id: 'invalid' } },
  {
    name: 'unchanged Submitted status',
    body: { ...claim, status: 'SUBMITTED' },
  },
  { name: 'missing version', body: { ...claim, version: undefined } },
  { name: 'string version', body: { ...claim, version: '4' } },
  { name: 'zero version', body: { ...claim, version: 0 } },
  { name: 'fractional version', body: { ...claim, version: 1.5 } },
  { name: 'overflow version', body: { ...claim, version: 2_147_483_648 } },
  { name: 'null assessor', body: { ...claim, assignedAssessorId: null } },
  {
    name: 'invalid assessor UUID',
    body: { ...claim, assignedAssessorId: 'invalid' },
  },
]) {
  test(`rejects ${name} without retrying`, async ({ page }) => {
    const calls = await mockStart(page, (route) =>
      route.fulfill({ json: body }),
    );
    await page.goto('/');
    expect(await begin(page)).toEqual({ error: 'ZodError' });
    expect(calls).toHaveLength(1);
  });
}
test('accepts the maximum response version', async ({ page }) => {
  const data = { ...claim, version: 2_147_483_647 };
  await mockStart(page, (route) => route.fulfill({ json: data }));
  await page.goto('/');
  expect(await begin(page)).toEqual({
    result: { status: 'started', claim: data },
  });
});
test('propagates malformed JSON without repeating the write', async ({
  page,
}) => {
  const calls = await mockStart(page, (route) =>
    route.fulfill({ contentType: 'application/json', body: '{' }),
  );
  await page.goto('/');
  expect(await begin(page)).toEqual({ error: 'SyntaxError' });
  expect(calls).toHaveLength(1);
});
test('propagates network failures without repeating the write', async ({
  page,
}) => {
  const calls = await mockStart(page, (route) => route.abort('failed'));
  await page.goto('/');
  expect(await begin(page)).toEqual({ error: 'TypeError' });
  expect(calls).toHaveLength(1);
});
test('rejects invalid configuration before sending a write', async ({
  page,
}) => {
  const calls = await mockStart(page);
  await page.route('**/src/config.ts*', (route) =>
    route.fulfill({
      contentType: 'application/javascript',
      body: `export const apiConfiguration = { valid: false, message: 'Fictional invalid configuration' }; export const authConfiguration = { valid: false, message: 'Fictional disabled Auth' };`,
    }),
  );
  await page.goto('/');
  expect(await begin(page)).toEqual({ error: 'Error' });
  expect(calls).toEqual([]);
});

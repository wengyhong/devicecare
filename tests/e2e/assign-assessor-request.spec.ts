import type { Page, Route } from '@playwright/test';
import { test, expect } from './helpers/auth-mock.js';

const claimId = '11111111-1111-4111-8111-111111111111';
const input = {
  assessorId: '22222222-2222-4222-8222-222222222222',
  expectedVersion: 1,
};
const claim = {
  id: claimId,
  status: 'SUBMITTED',
  version: 2,
  assignedAssessorId: input.assessorId,
};

async function mockAssignment(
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
      url.pathname.endsWith('/assessor'),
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

async function assign(page: Page, id = claimId) {
  return page.evaluate(
    async ({ id, input }) => {
      const modulePath = '/src/claims/assign-assessor.ts';
      const { assignAssessor } = await import(modulePath);
      try {
        return {
          result: await assignAssessor(id, input, 'fictional-assignment-token'),
        };
      } catch (error) {
        return { error: error instanceof Error ? error.name : 'Unknown error' };
      }
    },
    { id, input },
  );
}

test('PATCHes the selected claim with JSON input, expected version and bearer token', async ({
  page,
}) => {
  const calls = await mockAssignment(page);
  await page.goto('/');
  expect(await assign(page)).toEqual({ result: { status: 'assigned', claim } });
  expect(calls).toEqual([
    {
      url: `http://127.0.0.1:3002/api/claims/${claimId}/assessor`,
      method: 'PATCH',
      authorization: 'Bearer fictional-assignment-token',
      contentType: 'application/json',
      body: input,
    },
  ]);
});

test('encodes the claim ID into one URL segment', async ({ page }) => {
  const calls = await mockAssignment(page, (route) =>
    route.fulfill({ status: 400 }),
  );
  await page.goto('/');
  const id = 'claim/other?role=ADMIN#fragment';
  expect(await assign(page, id)).toEqual({ result: { status: 'invalid' } });
  expect(new URL(calls[0].url).pathname).toBe(
    `/api/claims/${encodeURIComponent(id)}/assessor`,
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
    const calls = await mockAssignment(page, (route) =>
      route.fulfill({ status, body: 'not JSON' }),
    );
    await page.goto('/');
    expect(await assign(page)).toEqual({ result: { status: expected } });
    expect(calls).toHaveLength(1);
  });
}

for (const status of [201, 500, 503]) {
  test(`rejects unexpected status ${status} without repeating the write`, async ({
    page,
  }) => {
    const calls = await mockAssignment(page, (route) =>
      route.fulfill({ status }),
    );
    await page.goto('/');
    expect(await assign(page)).toEqual({ error: 'Error' });
    expect(calls).toHaveLength(1);
  });
}

for (const { name, body } of [
  { name: 'array response', body: [] },
  { name: 'invalid claim UUID', body: { ...claim, id: 'invalid' } },
  {
    name: 'unexpected workflow status',
    body: { ...claim, status: 'ASSESSMENT' },
  },
  { name: 'missing version', body: { ...claim, version: undefined } },
  { name: 'string version', body: { ...claim, version: '2' } },
  { name: 'zero version', body: { ...claim, version: 0 } },
  { name: 'fractional version', body: { ...claim, version: 1.5 } },
  { name: 'overflow version', body: { ...claim, version: 2_147_483_648 } },
  { name: 'null assessor', body: { ...claim, assignedAssessorId: null } },
  {
    name: 'invalid assessor UUID',
    body: { ...claim, assignedAssessorId: 'invalid' },
  },
]) {
  test(`rejects ${name} without retrying the write`, async ({ page }) => {
    const calls = await mockAssignment(page, (route) =>
      route.fulfill({ json: body }),
    );
    await page.goto('/');
    expect(await assign(page)).toEqual({ error: 'ZodError' });
    expect(calls).toHaveLength(1);
  });
}

for (const version of [1, 2_147_483_647]) {
  test(`accepts valid version ${version}, including unchanged assignments`, async ({
    page,
  }) => {
    const data = { ...claim, version };
    await mockAssignment(page, (route) => route.fulfill({ json: data }));
    await page.goto('/');
    expect(await assign(page)).toEqual({
      result: { status: 'assigned', claim: data },
    });
  });
}

test('propagates malformed JSON without repeating the write', async ({
  page,
}) => {
  const calls = await mockAssignment(page, (route) =>
    route.fulfill({ contentType: 'application/json', body: '{' }),
  );
  await page.goto('/');
  expect(await assign(page)).toEqual({ error: 'SyntaxError' });
  expect(calls).toHaveLength(1);
});

test('propagates a network failure without repeating the write', async ({
  page,
}) => {
  const calls = await mockAssignment(page, (route) => route.abort('failed'));
  await page.goto('/');
  expect(await assign(page)).toEqual({ error: 'TypeError' });
  expect(calls).toHaveLength(1);
});

test('rejects invalid API configuration before sending a write', async ({
  page,
}) => {
  const calls = await mockAssignment(page);
  await page.route('**/src/config.ts*', (route) =>
    route.fulfill({
      contentType: 'application/javascript',
      body: `export const apiConfiguration = { valid: false, message: 'Fictional invalid configuration' }; export const authConfiguration = { valid: false, message: 'Fictional disabled Auth' };`,
    }),
  );
  await page.goto('/');
  expect(await assign(page)).toEqual({ error: 'Error' });
  expect(calls).toEqual([]);
});

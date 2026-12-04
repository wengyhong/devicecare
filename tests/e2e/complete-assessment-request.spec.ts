import type { Page, Route } from '@playwright/test';
import { test, expect } from './helpers/auth-mock.js';

const id = '11111111-1111-4111-8111-111111111111';
const findings =
  'Fictional device does not power on.\nCharging port is damaged.';
const claim = {
  id,
  status: 'DECISION_PENDING',
  version: 4,
  assignedAssessorId: '22222222-2222-4222-8222-222222222222',
  assessment: {
    id: '33333333-3333-4333-8333-333333333333',
    assessorId: '22222222-2222-4222-8222-222222222222',
    findings,
    createdAt: '2026-12-04T04:00:00.123Z',
  },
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
      url.pathname.endsWith('/assessment/complete'),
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
async function complete(page: Page, claimId = id) {
  return page.evaluate(
    async ({ claimId, findings }) => {
      const path = '/src/claims/complete-assessment.ts';
      const { completeAssessment } = await import(path);
      try {
        return {
          result: await completeAssessment(
            claimId,
            { expectedVersion: 3, findings },
            'fictional-assessment-token',
          ),
        };
      } catch (error) {
        return { error: error instanceof Error ? error.name : 'Unknown error' };
      }
    },
    { claimId, findings },
  );
}

test('PATCHes findings and the viewed version with the bearer token', async ({
  page,
}) => {
  const calls = await mockCompletion(page);
  await page.goto('/');
  expect(await complete(page)).toEqual({
    result: { status: 'completed', claim },
  });
  expect(calls).toEqual([
    {
      url: `http://127.0.0.1:3002/api/claims/${id}/assessment/complete`,
      method: 'PATCH',
      authorization: 'Bearer fictional-assessment-token',
      contentType: 'application/json',
      body: { expectedVersion: 3, findings },
    },
  ]);
});
test('encodes the claim ID as one path segment', async ({ page }) => {
  const calls = await mockCompletion(page, (route) =>
    route.fulfill({ status: 400 }),
  );
  await page.goto('/');
  const claimId = 'claim/other?role=ADMIN#fragment';
  expect(await complete(page, claimId)).toEqual({
    result: { status: 'invalid' },
  });
  expect(new URL(calls[0].url).pathname).toBe(
    `/api/claims/${encodeURIComponent(claimId)}/assessment/complete`,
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
    const calls = await mockCompletion(page, (route) =>
      route.fulfill({ status, body: 'not JSON' }),
    );
    await page.goto('/');
    expect(await complete(page)).toEqual({ result: { status: expected } });
    expect(calls).toHaveLength(1);
  });
}
for (const status of [201, 500, 503]) {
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
  { name: 'array response', body: [] },
  { name: 'invalid claim UUID', body: { ...claim, id: 'invalid' } },
  {
    name: 'unchanged Assessment status',
    body: { ...claim, status: 'ASSESSMENT' },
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
  { name: 'missing assessment', body: { ...claim, assessment: undefined } },
  { name: 'null assessment', body: { ...claim, assessment: null } },
  {
    name: 'invalid assessment UUID',
    body: { ...claim, assessment: { ...claim.assessment, id: 'invalid' } },
  },
  {
    name: 'invalid assessment actor UUID',
    body: {
      ...claim,
      assessment: { ...claim.assessment, assessorId: 'invalid' },
    },
  },
  {
    name: 'missing findings',
    body: {
      ...claim,
      assessment: { ...claim.assessment, findings: undefined },
    },
  },
  {
    name: 'empty findings',
    body: { ...claim, assessment: { ...claim.assessment, findings: '' } },
  },
  {
    name: 'overlong findings',
    body: {
      ...claim,
      assessment: { ...claim.assessment, findings: 'x'.repeat(4001) },
    },
  },
  {
    name: 'invalid assessment timestamp',
    body: {
      ...claim,
      assessment: { ...claim.assessment, createdAt: 'not-a-date' },
    },
  },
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
test('accepts findings at the maximum length and preserves their internal formatting', async ({
  page,
}) => {
  const findings = `${'x'.repeat(3998)}\nY`;
  const data = { ...claim, assessment: { ...claim.assessment, findings } };
  await mockCompletion(page, (route) => route.fulfill({ json: data }));
  await page.goto('/');
  expect(await complete(page)).toEqual({
    result: { status: 'completed', claim: data },
  });
});

test('accepts the maximum response version', async ({ page }) => {
  const data = { ...claim, version: 2_147_483_647 };
  await mockCompletion(page, (route) => route.fulfill({ json: data }));
  await page.goto('/');
  expect(await complete(page)).toEqual({
    result: { status: 'completed', claim: data },
  });
});
test('propagates malformed JSON without repeating the write', async ({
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
test('rejects invalid configuration before sending a write', async ({
  page,
}) => {
  const calls = await mockCompletion(page);
  await page.route('**/src/config.ts*', (route) =>
    route.fulfill({
      contentType: 'application/javascript',
      body: `export const apiConfiguration = { valid: false, message: 'Fictional invalid configuration' }; export const authConfiguration = { valid: false, message: 'Fictional disabled Auth' };`,
    }),
  );
  await page.goto('/');
  expect(await complete(page)).toEqual({ error: 'Error' });
  expect(calls).toEqual([]);
});

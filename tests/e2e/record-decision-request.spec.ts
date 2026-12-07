import type { Page, Route } from '@playwright/test';
import { test, expect } from './helpers/auth-mock.js';

const id = '11111111-1111-4111-8111-111111111111';
const input = { expectedVersion: 5, outcome: 'REPAIR' };
const repair = {
  id,
  status: 'ACTION_IN_PROGRESS',
  version: 6,
  resolvedAt: null,
  decision: {
    id: '22222222-2222-4222-8222-222222222222',
    decidedById: '33333333-3333-4333-8333-333333333333',
    outcome: 'REPAIR',
    rejectionReason: null,
    createdAt: '2026-12-04T04:00:00.123Z',
  },
};
const replacement = {
  ...repair,
  decision: { ...repair.decision, outcome: 'REPLACEMENT' },
};
const rejection = {
  ...repair,
  status: 'RESOLVED',
  resolvedAt: '2026-12-04T04:00:00.123Z',
  decision: {
    ...repair.decision,
    outcome: 'REJECTION',
    rejectionReason: 'Fictional policy excludes accidental damage.',
  },
};

async function mockDecision(
  page: Page,
  handler: (route: Route) => Promise<void> = (route) =>
    route.fulfill({ status: 201, json: repair }),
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
      url.pathname.endsWith('/decision'),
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
async function record(
  page: Page,
  claimId = id,
  payload: {
    expectedVersion: number;
    outcome: string;
    rejectionReason?: string;
  } = input,
) {
  return page.evaluate(
    async ({ claimId, payload }) => {
      const path = '/src/claims/record-decision.ts';
      const { recordDecision } = await import(path);
      try {
        return {
          result: await recordDecision(
            claimId,
            payload,
            'fictional-decision-token',
          ),
        };
      } catch (error) {
        return { error: error instanceof Error ? error.name : 'Unknown error' };
      }
    },
    { claimId, payload },
  );
}

for (const { payload, response } of [
  { payload: input, response: repair },
  { payload: { ...input, outcome: 'REPLACEMENT' }, response: replacement },
  {
    payload: {
      ...input,
      outcome: 'REJECTION',
      rejectionReason: rejection.decision.rejectionReason,
    },
    response: rejection,
  },
]) {
  test(`POSTs ${payload.outcome} with the viewed version and validates its 201 response`, async ({
    page,
  }) => {
    const calls = await mockDecision(page, (route) =>
      route.fulfill({ status: 201, json: response }),
    );
    await page.goto('/');
    expect(await record(page, id, payload)).toEqual({
      result: { status: 'recorded', claim: response },
    });
    expect(calls).toEqual([
      {
        url: `http://127.0.0.1:3002/api/claims/${id}/decision`,
        method: 'POST',
        authorization: 'Bearer fictional-decision-token',
        contentType: 'application/json',
        body: payload,
      },
    ]);
  });
}
test('encodes the claim ID as one path segment', async ({ page }) => {
  const calls = await mockDecision(page, (route) =>
    route.fulfill({ status: 400 }),
  );
  await page.goto('/');
  const claimId = 'claim/other?role=ADMIN#fragment';
  expect(await record(page, claimId)).toEqual({
    result: { status: 'invalid' },
  });
  expect(new URL(calls[0].url).pathname).toBe(
    `/api/claims/${encodeURIComponent(claimId)}/decision`,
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
    const calls = await mockDecision(page, (route) =>
      route.fulfill({ status, body: 'not JSON' }),
    );
    await page.goto('/');
    expect(await record(page)).toEqual({ result: { status: expected } });
    expect(calls).toHaveLength(1);
  });
}
for (const status of [200, 202, 500, 503]) {
  test(`rejects unexpected status ${status} without repeating the write`, async ({
    page,
  }) => {
    const calls = await mockDecision(page, (route) =>
      route.fulfill({ status }),
    );
    await page.goto('/');
    expect(await record(page)).toEqual({ error: 'Error' });
    expect(calls).toHaveLength(1);
  });
}
for (const { name, body } of [
  { name: 'array response', body: [] },
  { name: 'invalid claim UUID', body: { ...repair, id: 'invalid' } },
  { name: 'unknown status', body: { ...repair, status: 'DECISION_PENDING' } },
  { name: 'missing decision', body: { ...repair, decision: undefined } },
  { name: 'null decision', body: { ...repair, decision: null } },
  { name: 'zero version', body: { ...repair, version: 0 } },
  { name: 'string version', body: { ...repair, version: '6' } },
  { name: 'fractional version', body: { ...repair, version: 1.5 } },
  { name: 'overflow version', body: { ...repair, version: 2_147_483_648 } },
  {
    name: 'invalid decision UUID',
    body: { ...repair, decision: { ...repair.decision, id: 'invalid' } },
  },
  {
    name: 'invalid deciding actor UUID',
    body: {
      ...repair,
      decision: { ...repair.decision, decidedById: 'invalid' },
    },
  },
  {
    name: 'invalid decision timestamp',
    body: { ...repair, decision: { ...repair.decision, createdAt: 'invalid' } },
  },
  {
    name: 'unknown outcome',
    body: { ...repair, decision: { ...repair.decision, outcome: 'REFUND' } },
  },
  {
    name: 'repair with a resolution timestamp',
    body: { ...repair, resolvedAt: rejection.resolvedAt },
  },
  {
    name: 'repair with a rejection reason',
    body: {
      ...repair,
      decision: { ...repair.decision, rejectionReason: 'Fictional reason' },
    },
  },
  {
    name: 'rejection still in progress',
    body: { ...rejection, status: 'ACTION_IN_PROGRESS' },
  },
  {
    name: 'resolved repair',
    body: { ...repair, status: 'RESOLVED', resolvedAt: rejection.resolvedAt },
  },
  {
    name: 'rejection without a resolution timestamp',
    body: { ...rejection, resolvedAt: null },
  },
  {
    name: 'rejection with an invalid resolution timestamp',
    body: { ...rejection, resolvedAt: 'invalid' },
  },
  {
    name: 'rejection without a reason',
    body: {
      ...rejection,
      decision: { ...rejection.decision, rejectionReason: null },
    },
  },
  {
    name: 'rejection with an empty reason',
    body: {
      ...rejection,
      decision: { ...rejection.decision, rejectionReason: '' },
    },
  },
  {
    name: 'rejection with a whitespace-only reason',
    body: {
      ...rejection,
      decision: { ...rejection.decision, rejectionReason: ' \n\t ' },
    },
  },
  {
    name: 'rejection with an overlong reason',
    body: {
      ...rejection,
      decision: { ...rejection.decision, rejectionReason: 'x'.repeat(2001) },
    },
  },
]) {
  test(`rejects ${name} without retrying`, async ({ page }) => {
    const calls = await mockDecision(page, (route) =>
      route.fulfill({ status: 201, json: body }),
    );
    await page.goto('/');
    expect(await record(page)).toEqual({ error: 'ZodError' });
    expect(calls).toHaveLength(1);
  });
}
test('accepts the maximum response version', async ({ page }) => {
  const data = { ...repair, version: 2_147_483_647 };
  await mockDecision(page, (route) =>
    route.fulfill({ status: 201, json: data }),
  );
  await page.goto('/');
  expect(await record(page)).toEqual({
    result: { status: 'recorded', claim: data },
  });
});
test('accepts a maximum-length rejection reason and preserves internal line breaks', async ({
  page,
}) => {
  const reason = `${'x'.repeat(1998)}\nY`;
  const data = {
    ...rejection,
    decision: { ...rejection.decision, rejectionReason: reason },
  };
  await mockDecision(page, (route) =>
    route.fulfill({ status: 201, json: data }),
  );
  await page.goto('/');
  expect(
    await record(page, id, {
      expectedVersion: 5,
      outcome: 'REJECTION',
      rejectionReason: reason,
    }),
  ).toEqual({ result: { status: 'recorded', claim: data } });
});
test('propagates malformed JSON without repeating the write', async ({
  page,
}) => {
  const calls = await mockDecision(page, (route) =>
    route.fulfill({ status: 201, contentType: 'application/json', body: '{' }),
  );
  await page.goto('/');
  expect(await record(page)).toEqual({ error: 'SyntaxError' });
  expect(calls).toHaveLength(1);
});
test('propagates network failures without repeating the write', async ({
  page,
}) => {
  const calls = await mockDecision(page, (route) => route.abort('failed'));
  await page.goto('/');
  expect(await record(page)).toEqual({ error: 'TypeError' });
  expect(calls).toHaveLength(1);
});
test('rejects invalid API configuration before sending a write', async ({
  page,
}) => {
  const calls = await mockDecision(page);
  await page.route('**/src/config.ts*', (route) =>
    route.fulfill({
      contentType: 'application/javascript',
      body: `export const apiConfiguration = { valid: false, message: 'Fictional invalid configuration' }; export const authConfiguration = { valid: false, message: 'Fictional disabled Auth' };`,
    }),
  );
  await page.goto('/');
  expect(await record(page)).toEqual({ error: 'Error' });
  expect(calls).toEqual([]);
});

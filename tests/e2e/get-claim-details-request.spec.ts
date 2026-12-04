import type { Page } from '@playwright/test';
import { test, expect, fictionalClaimDetails } from './helpers/auth-mock.js';

async function getDetails(page: Page, id = fictionalClaimDetails.id) {
  return page.evaluate(async (id) => {
    const modulePath = '/src/claims/get-claim-details.ts';
    const { getClaimDetails } = await import(modulePath);
    try {
      return { result: await getClaimDetails(id, 'fictional-details-token') };
    } catch (error) {
      return {
        error: error instanceof Error ? error.name : 'Unknown error',
        message: error instanceof Error ? error.message : '',
      };
    }
  }, id);
}

test('GETs the exact claim with a bearer token and validates its details', async ({
  page,
  services,
}) => {
  await page.goto('/');
  expect(await getDetails(page)).toEqual({
    result: { status: 'ready', data: fictionalClaimDetails },
  });
  expect(services.claimDetailCalls).toEqual([
    {
      url: `http://127.0.0.1:3002/api/claims/${fictionalClaimDetails.id}`,
      authorization: 'Bearer fictional-details-token',
      method: 'GET',
    },
  ]);
});

test('encodes reserved characters into one path segment rather than a query or another route', async ({
  page,
  services,
}) => {
  services.getClaimDetails = (route) => route.fulfill({ status: 400 });
  await page.goto('/');
  const id = 'claim/other?role=ADMIN#fragment';
  expect(await getDetails(page, id)).toEqual({ result: { status: 'invalid' } });
  const url = new URL(services.claimDetailCalls[0].url);
  expect(url.pathname).toBe(`/api/claims/${encodeURIComponent(id)}`);
  expect(url.search).toBe('');
  expect(url.hash).toBe('');
});

for (const status of [
  'SUBMITTED',
  'ASSESSMENT',
  'DECISION_PENDING',
  'ACTION_IN_PROGRESS',
  'RESOLVED',
]) {
  test(`accepts ${status} details beyond the initial creation version`, async ({
    page,
    services,
  }) => {
    const data = {
      ...fictionalClaimDetails,
      status,
      version: 5,
      resolvedAt: status === 'RESOLVED' ? '2026-12-04T04:00:00.123Z' : null,
    };
    services.getClaimDetails = (route) => route.fulfill({ json: data });
    await page.goto('/');
    expect(await getDetails(page)).toEqual({
      result: { status: 'ready', data },
    });
  });
}

test('accepts Return details and preserves a leap-day purchase date', async ({
  page,
  services,
}) => {
  const data = {
    ...fictionalClaimDetails,
    type: 'RETURN',
    purchase: {
      ...fictionalClaimDetails.purchase,
      purchasedOn: '2024-02-29',
    },
  };
  services.getClaimDetails = (route) => route.fulfill({ json: data });
  await page.goto('/');
  expect(await getDetails(page)).toEqual({ result: { status: 'ready', data } });
});

test('accepts the assigned assessor ID and display name', async ({
  page,
  services,
}) => {
  const data = {
    ...fictionalClaimDetails,
    assignedAssessor: {
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      displayName: 'Fictional Warehouse Staff',
    },
  };
  services.getClaimDetails = (route) => route.fulfill({ json: data });
  await page.goto('/');
  expect(await getDetails(page)).toEqual({ result: { status: 'ready', data } });
});

const savedAssessment = {
  id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  assessorId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
  findings: 'Fictional assessment findings.\nSecond line.',
  createdAt: '2026-12-04T04:00:00.123Z',
  assessor: {
    id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
    displayName: 'Fictional Assessor',
  },
};
test('validates the saved assessment and its recorded assessor in claim details', async ({
  page,
  services,
}) => {
  const data = {
    ...fictionalClaimDetails,
    status: 'DECISION_PENDING',
    assessment: savedAssessment,
  };
  services.getClaimDetails = (route) => route.fulfill({ json: data });
  await page.goto('/');
  expect(await getDetails(page)).toEqual({ result: { status: 'ready', data } });
});

for (const { name, assessment } of [
  { name: 'missing assessment field', assessment: undefined },
  {
    name: 'missing recorded assessor',
    assessment: { ...savedAssessment, assessor: undefined },
  },
  {
    name: 'invalid recorded assessor UUID',
    assessment: {
      ...savedAssessment,
      assessor: { ...savedAssessment.assessor, id: 'invalid' },
    },
  },
  {
    name: 'empty recorded assessor name',
    assessment: {
      ...savedAssessment,
      assessor: { ...savedAssessment.assessor, displayName: '' },
    },
  },
  {
    name: 'invalid saved findings',
    assessment: { ...savedAssessment, findings: 123 },
  },
]) {
  test(`rejects ${name} in the assessment detail contract`, async ({
    page,
    services,
  }) => {
    services.getClaimDetails = (route) =>
      route.fulfill({ json: { ...fictionalClaimDetails, assessment } });
    await page.goto('/');
    expect(await getDetails(page)).toMatchObject({ error: 'ZodError' });
  });
}

for (const assignedAssessor of [
  undefined,
  { id: 'invalid', displayName: 'Fictional Assessor' },
  { id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', displayName: '' },
]) {
  test(`rejects a missing or malformed current assessor: ${JSON.stringify(assignedAssessor)}`, async ({
    page,
    services,
  }) => {
    services.getClaimDetails = (route) =>
      route.fulfill({ json: { ...fictionalClaimDetails, assignedAssessor } });
    await page.goto('/');
    expect(await getDetails(page)).toMatchObject({ error: 'ZodError' });
  });
}

for (const [status, expected] of [
  [400, 'invalid'],
  [401, 'unauthenticated'],
  [403, 'forbidden'],
  [404, 'not_found'],
] as const) {
  test(`maps ${status} to ${expected} without parsing an error body`, async ({
    page,
    services,
  }) => {
    services.getClaimDetails = (route) =>
      route.fulfill({ status, body: 'not JSON' });
    await page.goto('/');
    expect(await getDetails(page)).toEqual({ result: { status: expected } });
  });
}

for (const status of [201, 409, 500, 503]) {
  test(`rejects unexpected status ${status} without retrying`, async ({
    page,
    services,
  }) => {
    services.getClaimDetails = (route) => route.fulfill({ status });
    await page.goto('/');
    expect(await getDetails(page)).toEqual({
      error: 'Error',
      message: 'Unable to load claim details. Please try again.',
    });
    expect(services.claimDetailCalls).toHaveLength(1);
  });
}

for (const { name, body } of [
  { name: 'null body', body: null },
  { name: 'invalid UUID', body: { ...fictionalClaimDetails, id: 'invalid' } },
  {
    name: 'missing claim type',
    body: { ...fictionalClaimDetails, type: undefined },
  },
  {
    name: 'invalid status',
    body: { ...fictionalClaimDetails, status: 'UNKNOWN' },
  },
  {
    name: 'empty description',
    body: { ...fictionalClaimDetails, description: '' },
  },
  {
    name: 'overlong description',
    body: { ...fictionalClaimDetails, description: 'A'.repeat(2001) },
  },
  { name: 'zero version', body: { ...fictionalClaimDetails, version: 0 } },
  { name: 'string version', body: { ...fictionalClaimDetails, version: '1' } },
  {
    name: 'fractional version',
    body: { ...fictionalClaimDetails, version: 1.5 },
  },
  {
    name: 'invalid creation timestamp',
    body: { ...fictionalClaimDetails, createdAt: 'invalid' },
  },
  {
    name: 'invalid update timestamp',
    body: { ...fictionalClaimDetails, updatedAt: 'invalid' },
  },
  {
    name: 'invalid resolution timestamp',
    body: { ...fictionalClaimDetails, resolvedAt: 'invalid' },
  },
  {
    name: 'missing resolution field',
    body: { ...fictionalClaimDetails, resolvedAt: undefined },
  },
  {
    name: 'missing purchase',
    body: { ...fictionalClaimDetails, purchase: null },
  },
  {
    name: 'invalid purchase UUID',
    body: {
      ...fictionalClaimDetails,
      purchase: { ...fictionalClaimDetails.purchase, id: 'invalid' },
    },
  },
  {
    name: 'impossible purchase date',
    body: {
      ...fictionalClaimDetails,
      purchase: {
        ...fictionalClaimDetails.purchase,
        purchasedOn: '2026-02-30',
      },
    },
  },
  {
    name: 'timestamp as purchase date',
    body: {
      ...fictionalClaimDetails,
      purchase: {
        ...fictionalClaimDetails.purchase,
        purchasedOn: '2026-12-03T00:00:00Z',
      },
    },
  },
  {
    name: 'invalid warranty duration',
    body: {
      ...fictionalClaimDetails,
      purchase: { ...fictionalClaimDetails.purchase, warrantyMonths: 0 },
    },
  },
  {
    name: 'overflow warranty duration',
    body: {
      ...fictionalClaimDetails,
      purchase: {
        ...fictionalClaimDetails.purchase,
        warrantyMonths: 2147483648,
      },
    },
  },
  {
    name: 'empty brand',
    body: {
      ...fictionalClaimDetails,
      purchase: {
        ...fictionalClaimDetails.purchase,
        device: { ...fictionalClaimDetails.purchase.device, brand: '' },
      },
    },
  },
  {
    name: 'overlong model',
    body: {
      ...fictionalClaimDetails,
      purchase: {
        ...fictionalClaimDetails.purchase,
        device: {
          ...fictionalClaimDetails.purchase.device,
          modelName: 'A'.repeat(101),
        },
      },
    },
  },
  {
    name: 'device returned as store',
    body: {
      ...fictionalClaimDetails,
      purchase: {
        ...fictionalClaimDetails.purchase,
        store: fictionalClaimDetails.purchase.device,
      },
    },
  },
]) {
  test(`rejects a malformed response with ${name}`, async ({
    page,
    services,
  }) => {
    services.getClaimDetails = (route) => route.fulfill({ json: body });
    await page.goto('/');
    expect(await getDetails(page)).toMatchObject({ error: 'ZodError' });
  });
}

test('propagates invalid JSON from a successful response', async ({
  page,
  services,
}) => {
  services.getClaimDetails = (route) =>
    route.fulfill({ contentType: 'application/json', body: '{' });
  await page.goto('/');
  expect(await getDetails(page)).toMatchObject({ error: 'SyntaxError' });
});

test('propagates a network failure without retrying', async ({
  page,
  services,
}) => {
  services.getClaimDetails = (route) => route.abort('failed');
  await page.goto('/');
  expect(await getDetails(page)).toMatchObject({ error: 'TypeError' });
  expect(services.claimDetailCalls).toHaveLength(1);
});

test('passes the abort signal through without sending an already cancelled request', async ({
  page,
  services,
}) => {
  await page.goto('/');
  const outcome = await page.evaluate(async (id) => {
    const modulePath = '/src/claims/get-claim-details.ts';
    const { getClaimDetails } = await import(modulePath);
    const controller = new AbortController();
    controller.abort();
    try {
      await getClaimDetails(id, 'fictional-details-token', controller.signal);
      return 'unexpected success';
    } catch (error) {
      return error instanceof Error ? error.name : 'Unknown error';
    }
  }, fictionalClaimDetails.id);
  expect(outcome).toBe('AbortError');
  expect(services.claimDetailCalls).toEqual([]);
});

test('rejects invalid API configuration before requesting details', async ({
  page,
  services,
}) => {
  await page.route('**/src/config.ts*', (route) =>
    route.fulfill({
      contentType: 'application/javascript',
      body: `
    export const apiConfiguration = { valid: false, message: 'Fictional invalid API configuration' };
    export const authConfiguration = { valid: false, message: 'Fictional disabled Auth configuration' };
  `,
    }),
  );
  await page.goto('/');
  expect(await getDetails(page)).toEqual({
    error: 'Error',
    message: 'Fictional invalid API configuration',
  });
  expect(services.claimDetailCalls).toEqual([]);
});

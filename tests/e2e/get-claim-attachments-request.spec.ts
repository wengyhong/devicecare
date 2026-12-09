import type { Page } from '@playwright/test';
import { test, expect } from './helpers/auth-mock.js';

const claimId = '11111111-1111-4111-8111-111111111111';
const pattern = '**/api/claims/*/attachments';
const cors = { 'access-control-allow-origin': 'http://127.0.0.1:5174' };
const attachment = {
  id: '22222222-2222-4222-8222-222222222222',
  mimeType: 'image/png',
  sizeBytes: 128,
  createdAt: '2026-12-08T04:00:00.123Z',
};

async function getAttachments(page: Page, id = claimId) {
  return page.evaluate(async (id) => {
    const path = '/src/attachments/get-claim-attachments.ts';
    const { getClaimAttachments } = await import(path);
    try {
      return {
        result: await getClaimAttachments(id, 'fictional-photos-token'),
      };
    } catch (error) {
      return {
        error: error instanceof Error ? error.name : 'Unknown error',
        message: error instanceof Error ? error.message : '',
      };
    }
  }, id);
}

test('requests attachments with the bearer token and validates the response', async ({
  page,
}) => {
  const calls: {
    url: string;
    method: string;
    authorization: string | undefined;
  }[] = [];
  await page.route(pattern, async (route) => {
    const req = route.request();
    calls.push({
      url: req.url(),
      method: req.method(),
      authorization: req.headers().authorization,
    });
    await route.fulfill({ headers: cors, json: [attachment] });
  });
  await page.goto('/');
  expect(await getAttachments(page)).toEqual({
    result: { status: 'ready', data: [attachment] },
  });
  expect(calls).toEqual([
    {
      url: `http://127.0.0.1:3002/api/claims/${claimId}/attachments`,
      method: 'GET',
      authorization: 'Bearer fictional-photos-token',
    },
  ]);
});

test('accepts an empty attachment list', async ({ page }) => {
  await page.route(pattern, (route) =>
    route.fulfill({ headers: cors, json: [] }),
  );
  await page.goto('/');
  expect(await getAttachments(page)).toEqual({
    result: { status: 'ready', data: [] },
  });
});

test('encodes the claim ID as one path segment', async ({ page }) => {
  let requested = '';
  await page.route(pattern, (route) => {
    requested = route.request().url();
    return route.fulfill({ headers: cors, status: 400 });
  });
  await page.goto('/');
  const id = 'claim/other?role=ADMIN#fragment';
  expect(await getAttachments(page, id)).toEqual({
    result: { status: 'invalid' },
  });
  expect(new URL(requested).pathname).toBe(
    `/api/claims/${encodeURIComponent(id)}/attachments`,
  );
});

for (const [status, expected] of [
  [400, 'invalid'],
  [401, 'unauthenticated'],
  [403, 'forbidden'],
  [404, 'not_found'],
] as const) {
  test(`maps ${status} without parsing an error body`, async ({ page }) => {
    await page.route(pattern, (route) =>
      route.fulfill({ headers: cors, status, body: 'not JSON' }),
    );
    await page.goto('/');
    expect(await getAttachments(page)).toEqual({
      result: { status: expected },
    });
  });
}

for (const status of [201, 500, 503]) {
  test(`rejects unexpected status ${status} without retrying`, async ({
    page,
  }) => {
    let calls = 0;
    await page.route(pattern, (route) => {
      calls++;
      return route.fulfill({ headers: cors, status });
    });
    await page.goto('/');
    expect(await getAttachments(page)).toEqual({
      error: 'Error',
      message: 'Unable to load claim photos. Please try again.',
    });
    expect(calls).toBe(1);
  });
}

for (const { name, body } of [
  { name: 'non-array body', body: {} },
  { name: 'invalid ID', body: [{ ...attachment, id: 'invalid' }] },
  {
    name: 'unsupported MIME type',
    body: [{ ...attachment, mimeType: 'image/svg+xml' }],
  },
  { name: 'invalid size', body: [{ ...attachment, sizeBytes: 0 }] },
  {
    name: 'invalid timestamp',
    body: [{ ...attachment, createdAt: 'invalid' }],
  },
]) {
  test(`rejects ${name} in a successful HTTP response`, async ({ page }) => {
    await page.route(pattern, (route) =>
      route.fulfill({ headers: cors, json: body }),
    );
    await page.goto('/');
    expect(await getAttachments(page)).toMatchObject({ error: 'ZodError' });
  });
}

test('propagates malformed JSON', async ({ page }) => {
  await page.route(pattern, (route) =>
    route.fulfill({
      headers: cors,
      contentType: 'application/json',
      body: '{',
    }),
  );
  await page.goto('/');
  expect(await getAttachments(page)).toMatchObject({ error: 'SyntaxError' });
});

test('propagates network failures without retrying', async ({ page }) => {
  let calls = 0;
  await page.route(pattern, (route) => {
    calls++;
    return route.abort('failed');
  });
  await page.goto('/');
  expect(await getAttachments(page)).toMatchObject({ error: 'TypeError' });
  expect(calls).toBe(1);
});

test('passes an already-cancelled signal without sending a request', async ({
  page,
}) => {
  let calls = 0;
  await page.route(pattern, (route) => {
    calls++;
    return route.fulfill({ headers: cors, json: [] });
  });
  await page.goto('/');
  const result = await page.evaluate(async (id) => {
    const path = '/src/attachments/get-claim-attachments.ts';
    const { getClaimAttachments } = await import(path);
    const controller = new AbortController();
    controller.abort();
    try {
      await getClaimAttachments(id, 'fictional-token', controller.signal);
      return 'unexpected success';
    } catch (error) {
      return error instanceof Error ? error.name : 'Unknown error';
    }
  }, claimId);
  expect(result).toBe('AbortError');
  expect(calls).toBe(0);
});

test('propagates cancellation after a request has started', async ({
  page,
}) => {
  await page.route(pattern, async (route) => {
    await page.evaluate(() => {
      const state = window as unknown as { photoAbort: AbortController };
      state.photoAbort.abort();
    });
    await route.abort('aborted');
  });
  await page.goto('/');
  const result = await page.evaluate(async (id) => {
    const path = '/src/attachments/get-claim-attachments.ts';
    const { getClaimAttachments } = await import(path);
    const state = window as unknown as { photoAbort?: AbortController };
    state.photoAbort = new AbortController();
    try {
      await getClaimAttachments(id, 'fictional-token', state.photoAbort.signal);
      return 'unexpected success';
    } catch (error) {
      return error instanceof Error ? error.name : 'Unknown error';
    } finally {
      delete state.photoAbort;
    }
  }, claimId);
  expect(result).toBe('AbortError');
});

test('rejects invalid API configuration before fetching', async ({ page }) => {
  let calls = 0;
  await page.route('**/src/config.ts*', (route) =>
    route.fulfill({
      contentType: 'application/javascript',
      body: `export const apiConfiguration = { valid: false, message: 'Fictional invalid API configuration' };
      export const authConfiguration = { valid: false, message: 'Fictional disabled Auth' };`,
    }),
  );
  await page.route(pattern, (route) => {
    calls++;
    return route.fulfill({ headers: cors, json: [] });
  });
  await page.goto('/');
  expect(await getAttachments(page)).toEqual({
    error: 'Error',
    message: 'Fictional invalid API configuration',
  });
  expect(calls).toBe(0);
});

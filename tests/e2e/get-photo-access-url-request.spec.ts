import type { Page } from '@playwright/test';
import { test, expect } from './helpers/auth-mock.js';

const claimId = '11111111-1111-4111-8111-111111111111';
const attachmentId = '22222222-2222-4222-8222-222222222222';
const pattern = '**/api/claims/*/attachments/*/access-url';
const cors = { 'access-control-allow-origin': 'http://127.0.0.1:5174' };
const response = {
  url: 'https://exampleproject.supabase.co/storage/v1/object/sign/fictional/photo.png?token=fictional',
  expiresInSeconds: 60,
};

async function getUrl(page: Page, claim = claimId, attachment = attachmentId) {
  return page.evaluate(
    async ({ claim, attachment }) => {
      const path = '/src/attachments/get-photo-access-url.ts';
      const { getPhotoAccessUrl } = await import(path);
      try {
        return {
          result: await getPhotoAccessUrl(
            claim,
            attachment,
            'fictional-photo-token',
          ),
        };
      } catch (error) {
        return {
          error: error instanceof Error ? error.name : 'Unknown error',
          message: error instanceof Error ? error.message : '',
        };
      }
    },
    { claim, attachment },
  );
}

test('requests the selected photo with bearer authentication and validates the signed URL', async ({
  page,
}) => {
  const calls: {
    url: string;
    method: string;
    authorization: string | undefined;
  }[] = [];
  await page.route(pattern, (route) => {
    const req = route.request();
    calls.push({
      url: req.url(),
      method: req.method(),
      authorization: req.headers().authorization,
    });
    return route.fulfill({ headers: cors, json: response });
  });
  await page.goto('/');
  expect(await getUrl(page)).toEqual({
    result: { status: 'ready', data: response },
  });
  expect(calls).toEqual([
    {
      url: `http://127.0.0.1:3002/api/claims/${claimId}/attachments/${attachmentId}/access-url`,
      method: 'GET',
      authorization: 'Bearer fictional-photo-token',
    },
  ]);
});

test('explicitly disables response caching', async ({ page }) => {
  await page.goto('/');
  const result = await page.evaluate(async (response) => {
    const path = '/src/attachments/get-photo-access-url.ts';
    const { getPhotoAccessUrl } = await import(path);
    const original = window.fetch;
    let cache: RequestCache | undefined;
    window.fetch = async (_input, init) => {
      cache = init?.cache;
      return new Response(JSON.stringify(response), { status: 200 });
    };
    try {
      return {
        result: await getPhotoAccessUrl(
          'fictional-claim',
          'fictional-photo',
          'fictional-token',
        ),
        cache,
      };
    } finally {
      window.fetch = original;
    }
  }, response);
  expect(result).toEqual({
    result: { status: 'ready', data: response },
    cache: 'no-store',
  });
});

test('encodes both IDs as individual path segments', async ({ page }) => {
  let requested = '';
  await page.route(pattern, (route) => {
    requested = route.request().url();
    return route.fulfill({ headers: cors, status: 400 });
  });
  await page.goto('/');
  const claim = 'claim/other?role=ADMIN#fragment';
  const attachment = 'photo/other?bucket=public#fragment';
  expect(await getUrl(page, claim, attachment)).toEqual({
    result: { status: 'invalid' },
  });
  expect(new URL(requested).pathname).toBe(
    `/api/claims/${encodeURIComponent(claim)}/attachments/${encodeURIComponent(attachment)}/access-url`,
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
    expect(await getUrl(page)).toEqual({ result: { status: expected } });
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
    expect(await getUrl(page)).toEqual({
      error: 'Error',
      message: 'Unable to load photo. Please try again.',
    });
    expect(calls).toBe(1);
  });
}

for (const { name, body } of [
  { name: 'array body', body: [] },
  { name: 'malformed URL', body: { ...response, url: 'invalid' } },
  {
    name: 'HTTP URL',
    body: { ...response, url: 'http://example.invalid/photo.png' },
  },
  { name: 'incorrect expiry', body: { ...response, expiresInSeconds: 61 } },
  {
    name: 'misspelled expiry',
    body: { url: response.url, expiredInSeconds: 60 },
  },
]) {
  test(`rejects ${name} in a successful response`, async ({ page }) => {
    await page.route(pattern, (route) =>
      route.fulfill({ headers: cors, json: body }),
    );
    await page.goto('/');
    expect(await getUrl(page)).toMatchObject({ error: 'ZodError' });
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
  expect(await getUrl(page)).toMatchObject({ error: 'SyntaxError' });
});

test('propagates network errors without retrying', async ({ page }) => {
  let calls = 0;
  await page.route(pattern, (route) => {
    calls++;
    return route.abort('failed');
  });
  await page.goto('/');
  expect(await getUrl(page)).toMatchObject({ error: 'TypeError' });
  expect(calls).toBe(1);
});

test('forwards an already-cancelled signal without sending a request', async ({
  page,
}) => {
  let calls = 0;
  await page.route(pattern, (route) => {
    calls++;
    return route.fulfill({ headers: cors, json: response });
  });
  await page.goto('/');
  const result = await page.evaluate(
    async ({ claimId, attachmentId }) => {
      const path = '/src/attachments/get-photo-access-url.ts';
      const { getPhotoAccessUrl } = await import(path);
      const controller = new AbortController();
      controller.abort();
      try {
        await getPhotoAccessUrl(
          claimId,
          attachmentId,
          'fictional-token',
          controller.signal,
        );
        return 'unexpected success';
      } catch (error) {
        return error instanceof Error ? error.name : 'Unknown error';
      }
    },
    { claimId, attachmentId },
  );
  expect(result).toBe('AbortError');
  expect(calls).toBe(0);
});

test('propagates cancellation after the request starts', async ({ page }) => {
  await page.route(pattern, async (route) => {
    await page.evaluate(() =>
      (window as unknown as { photoAbort: AbortController }).photoAbort.abort(),
    );
    await route.abort('aborted');
  });
  await page.goto('/');
  const result = await page.evaluate(
    async ({ claimId, attachmentId }) => {
      const path = '/src/attachments/get-photo-access-url.ts';
      const { getPhotoAccessUrl } = await import(path);
      const state = window as unknown as { photoAbort?: AbortController };
      state.photoAbort = new AbortController();
      try {
        await getPhotoAccessUrl(
          claimId,
          attachmentId,
          'fictional-token',
          state.photoAbort.signal,
        );
        return 'unexpected success';
      } catch (error) {
        return error instanceof Error ? error.name : 'Unknown error';
      } finally {
        delete state.photoAbort;
      }
    },
    { claimId, attachmentId },
  );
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
    return route.fulfill({ headers: cors, json: response });
  });
  await page.goto('/');
  expect(await getUrl(page)).toEqual({
    error: 'Error',
    message: 'Fictional invalid API configuration',
  });
  expect(calls).toBe(0);
});

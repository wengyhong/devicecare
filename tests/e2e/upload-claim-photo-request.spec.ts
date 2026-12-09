import type { Page } from '@playwright/test';
import { test, expect } from './helpers/auth-mock.js';

const claimId = '11111111-1111-4111-8111-111111111111';
const pattern = '**/api/claims/*/attachments';
const cors = { 'access-control-allow-origin': 'http://127.0.0.1:5174' };
const bytes = [0, 1, 2, 128, 254, 255];
const attachment = {
  id: '22222222-2222-4222-8222-222222222222',
  claimId,
  mimeType: 'image/png',
  sizeBytes: bytes.length,
  createdAt: '2026-12-08T04:00:00.123Z',
};

async function upload(page: Page, id = claimId) {
  return page.evaluate(
    async ({ id, bytes }) => {
      const path = '/src/attachments/upload-claim-photo.ts';
      const { uploadClaimPhoto } = await import(path);
      const file = new File([new Uint8Array(bytes)], 'fictional-photo.png', {
        type: 'image/png',
      });
      try {
        return {
          result: await uploadClaimPhoto(id, file, 'fictional-photo-token'),
        };
      } catch (error) {
        return {
          error: error instanceof Error ? error.name : 'Unknown error',
          message: error instanceof Error ? error.message : '',
        };
      }
    },
    { id, bytes },
  );
}

test('POSTs exactly one multipart file with a browser boundary, intact bytes, and bearer authentication', async ({
  page,
}) => {
  const calls: {
    url: string;
    method: string;
    authorization: string | undefined;
    type: string;
    fields: string[];
    filename: string;
    mime: string;
    bytes: number[];
  }[] = [];
  await page.route(pattern, async (route) => {
    const req = route.request();
    const contentType = req.headers()['content-type'];
    const body = req.postDataBuffer();
    if (!body) throw new Error('Expected a multipart body');
    const form = await new Response(new Uint8Array(body), {
      headers: { 'content-type': contentType },
    }).formData();
    const file = form.get('file');
    if (!(file instanceof File)) throw new Error('Expected one file');
    calls.push({
      url: req.url(),
      method: req.method(),
      authorization: req.headers().authorization,
      type: contentType,
      fields: [...form.keys()],
      filename: file.name,
      mime: file.type,
      bytes: [...new Uint8Array(await file.arrayBuffer())],
    });
    await route.fulfill({ headers: cors, status: 201, json: attachment });
  });
  await page.goto('/');
  expect(await upload(page)).toEqual({
    result: { status: 'uploaded', attachment },
  });
  expect(calls).toHaveLength(1);
  expect(calls[0]).toEqual({
    url: `http://127.0.0.1:3002/api/claims/${claimId}/attachments`,
    method: 'POST',
    authorization: 'Bearer fictional-photo-token',
    type: expect.stringMatching(/^multipart\/form-data; boundary=.+/),
    fields: ['file'],
    filename: 'fictional-photo.png',
    mime: 'image/png',
    bytes,
  });
});

test('encodes the claim ID into one path segment', async ({ page }) => {
  let requested = '';
  await page.route(pattern, (route) => {
    requested = route.request().url();
    return route.fulfill({ headers: cors, status: 400 });
  });
  await page.goto('/');
  const id = 'claim/other?role=ADMIN#fragment';
  expect(await upload(page, id)).toEqual({ result: { status: 'invalid' } });
  expect(new URL(requested).pathname).toBe(
    `/api/claims/${encodeURIComponent(id)}/attachments`,
  );
});

for (const [status, expected] of [
  [400, 'invalid'],
  [401, 'unauthenticated'],
  [403, 'forbidden'],
  [404, 'not_found'],
  [409, 'conflict'],
  [413, 'too_large'],
  [415, 'unsupported_type'],
] as const) {
  test(`maps ${status} without parsing an error body`, async ({ page }) => {
    await page.route(pattern, (route) =>
      route.fulfill({ headers: cors, status, body: 'not JSON' }),
    );
    await page.goto('/');
    expect(await upload(page)).toEqual({ result: { status: expected } });
  });
}

for (const status of [200, 202, 500, 503]) {
  test(`treats unexpected ${status} as unconfirmed without retrying`, async ({
    page,
  }) => {
    let calls = 0;
    await page.route(pattern, (route) => {
      calls++;
      return route.fulfill({ headers: cors, status });
    });
    await page.goto('/');
    expect(await upload(page)).toEqual({
      error: 'Error',
      message:
        'Unable to confirm photo upload. Refresh the photo list before trying again.',
    });
    expect(calls).toBe(1);
  });
}

for (const { name, body } of [
  { name: 'array body', body: [] },
  { name: 'invalid attachment ID', body: { ...attachment, id: 'invalid' } },
  { name: 'invalid claim ID', body: { ...attachment, claimId: 'invalid' } },
  {
    name: 'unsupported MIME type',
    body: { ...attachment, mimeType: 'image/svg+xml' },
  },
  {
    name: 'oversized metadata',
    body: { ...attachment, sizeBytes: 5 * 1024 * 1024 + 1 },
  },
]) {
  test(`rejects ${name} in the upload response without retrying`, async ({
    page,
  }) => {
    let calls = 0;
    await page.route(pattern, (route) => {
      calls++;
      return route.fulfill({ headers: cors, status: 201, json: body });
    });
    await page.goto('/');
    expect(await upload(page)).toMatchObject({ error: 'ZodError' });
    expect(calls).toBe(1);
  });
}

test('propagates malformed success JSON without retrying', async ({ page }) => {
  let calls = 0;
  await page.route(pattern, (route) => {
    calls++;
    return route.fulfill({
      headers: cors,
      status: 201,
      contentType: 'application/json',
      body: '{',
    });
  });
  await page.goto('/');
  expect(await upload(page)).toMatchObject({ error: 'SyntaxError' });
  expect(calls).toBe(1);
});

test('propagates network failure without retrying the upload', async ({
  page,
}) => {
  let calls = 0;
  await page.route(pattern, (route) => {
    calls++;
    return route.abort('failed');
  });
  await page.goto('/');
  expect(await upload(page)).toMatchObject({ error: 'TypeError' });
  expect(calls).toBe(1);
});

for (const alreadyAborted of [true, false]) {
  test(`forwards ${alreadyAborted ? 'already-cancelled' : 'in-flight cancellation'} signals without retrying`, async ({
    page,
  }) => {
    let calls = 0;
    await page.route(pattern, async (route) => {
      calls++;
      await page.evaluate(() =>
        (
          window as unknown as { uploadAbort: AbortController }
        ).uploadAbort.abort(),
      );
      await route.abort('aborted');
    });
    await page.goto('/');
    const result = await page.evaluate(
      async ({ claimId, alreadyAborted }) => {
        const path = '/src/attachments/upload-claim-photo.ts';
        const { uploadClaimPhoto } = await import(path);
        const state = window as unknown as { uploadAbort?: AbortController };
        state.uploadAbort = new AbortController();
        if (alreadyAborted) state.uploadAbort.abort();
        try {
          await uploadClaimPhoto(
            claimId,
            new File(['fictional'], 'photo.png', { type: 'image/png' }),
            'fictional-token',
            state.uploadAbort.signal,
          );
          return 'unexpected success';
        } catch (error) {
          return error instanceof Error ? error.name : 'Unknown error';
        } finally {
          delete state.uploadAbort;
        }
      },
      { claimId, alreadyAborted },
    );
    expect(result).toBe('AbortError');
    expect(calls).toBe(alreadyAborted ? 0 : 1);
  });
}

test('rejects invalid API configuration before uploading', async ({ page }) => {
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
    return route.fulfill({ headers: cors, status: 201, json: attachment });
  });
  await page.goto('/');
  expect(await upload(page)).toEqual({
    error: 'Error',
    message: 'Fictional invalid API configuration',
  });
  expect(calls).toBe(0);
});

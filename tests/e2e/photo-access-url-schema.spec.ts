import type { Page } from '@playwright/test';
import { test, expect } from './helpers/auth-mock.js';

const response = {
  url: 'https://exampleproject.supabase.co/storage/v1/object/sign/fictional/photo.png?token=fictional',
  expiresInSeconds: 60,
};

async function parse(page: Page, values: unknown[]) {
  await page.goto('/');
  return page.evaluate(async (values) => {
    const path = '/src/attachments/photo-access-url.ts';
    const { photoAccessUrlSchema } = await import(path);
    return values.map((value) => {
      const result = photoAccessUrlSchema.safeParse(value);
      return result.success
        ? { success: true, data: result.data }
        : { success: false };
    });
  }, values);
}

test('accepts an HTTPS URL with its token and the exact API expiry field', async ({
  page,
}) => {
  expect(await parse(page, [response])).toEqual([
    { success: true, data: response },
  ]);
});

test('rejects malformed URLs and non-HTTPS protocols as validation failures without throwing', async ({
  page,
}) => {
  const values = [
    '',
    'invalid',
    '/relative/photo.png',
    'http://example.invalid/photo.png',
    'javascript:alert(1)',
    'data:image/png;base64,AA==',
    'ftp://example.invalid/photo.png',
  ].map((url) => ({ ...response, url }));
  expect(await parse(page, values)).toEqual(
    values.map(() => ({ success: false })),
  );
});

test('requires expiresInSeconds to be exactly the numeric value 60', async ({
  page,
}) => {
  const values = [0, -1, 59, 61, 60.5, '60', null].map((expiresInSeconds) => ({
    ...response,
    expiresInSeconds,
  }));
  values.push({
    url: response.url,
    expiredInSeconds: 60,
  } as unknown as typeof response);
  expect(await parse(page, values)).toEqual(
    values.map(() => ({ success: false })),
  );
});

test('rejects missing fields and non-object responses', async ({ page }) => {
  const values = [
    { url: response.url },
    { expiresInSeconds: 60 },
    null,
    [],
    'invalid',
  ];
  expect(await parse(page, values)).toEqual(
    values.map(() => ({ success: false })),
  );
});

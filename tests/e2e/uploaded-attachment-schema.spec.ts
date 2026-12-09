import type { Page } from '@playwright/test';
import { test, expect } from './helpers/auth-mock.js';

const response = {
  id: '11111111-1111-4111-8111-111111111111',
  claimId: '22222222-2222-4222-8222-222222222222',
  mimeType: 'image/png',
  sizeBytes: 128,
  createdAt: '2026-12-08T04:00:00.123Z',
};

async function parse(page: Page, values: unknown[]) {
  await page.goto('/');
  return page.evaluate(async (values) => {
    const path = '/src/attachments/uploaded-attachment.ts';
    const { uploadedAttachmentSchema } = await import(path);
    return values.map((value) => {
      const result = uploadedAttachmentSchema.safeParse(value);
      return result.success
        ? { success: true, data: result.data }
        : { success: false };
    });
  }, values);
}

test('accepts the upload response with supported MIME types and inclusive size boundaries', async ({
  page,
}) => {
  const values = ['image/jpeg', 'image/png', 'image/webp'].flatMap((mimeType) =>
    [1, 5 * 1024 * 1024].map((sizeBytes) => ({
      ...response,
      mimeType,
      sizeBytes,
    })),
  );
  expect(await parse(page, values)).toEqual(
    values.map((data) => ({ success: true, data })),
  );
});

test('requires a valid claim ID in addition to the attachment metadata', async ({
  page,
}) => {
  const withoutClaim = Object.fromEntries(
    Object.entries(response).filter(([key]) => key !== 'claimId'),
  );
  const values = [
    withoutClaim,
    ...['invalid', '', null, 123].map((claimId) => ({ ...response, claimId })),
  ];
  expect(await parse(page, values)).toEqual(
    values.map(() => ({ success: false })),
  );
});

test('retains inherited validation and requires every attachment metadata field', async ({
  page,
}) => {
  const missing = ['id', 'mimeType', 'sizeBytes', 'createdAt'].map((field) =>
    Object.fromEntries(
      Object.entries(response).filter(([key]) => key !== field),
    ),
  );
  const values = [
    ...missing,
    { ...response, id: 'invalid' },
    { ...response, mimeType: 'image/svg+xml' },
    ...[0, -1, 1.5, 5 * 1024 * 1024 + 1, '128'].map((sizeBytes) => ({
      ...response,
      sizeBytes,
    })),
    { ...response, createdAt: '2026-02-30T04:00:00Z' },
    { ...response, createdAt: '2026-12-08' },
    null,
    [],
  ];
  expect(await parse(page, values)).toEqual(
    values.map(() => ({ success: false })),
  );
});

test('strips internal storage fields from the parsed upload response', async ({
  page,
}) => {
  const value = {
    ...response,
    bucket: 'fictional-private-bucket',
    objectPath: 'claims/fictional.png',
  };
  expect(await parse(page, [value])).toEqual([
    { success: true, data: response },
  ]);
});

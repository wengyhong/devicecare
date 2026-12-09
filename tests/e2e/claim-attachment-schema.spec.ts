import type { Page } from '@playwright/test';
import { test, expect } from './helpers/auth-mock.js';

const attachment = {
  id: '11111111-1111-4111-8111-111111111111',
  mimeType: 'image/png',
  sizeBytes: 128,
  createdAt: '2026-12-08T04:00:00.123Z',
};

async function parse(page: Page, values: unknown[], list = false) {
  await page.goto('/');
  return page.evaluate(
    async ({ values, list }) => {
      const path = '/src/attachments/claim-attachment.ts';
      const { claimAttachmentSchema, claimAttachmentsSchema } = await import(
        path
      );
      const schema = list ? claimAttachmentsSchema : claimAttachmentSchema;
      return values.map((value) => {
        const result = schema.safeParse(value);
        return result.success
          ? { success: true, data: result.data }
          : { success: false };
      });
    },
    { values, list },
  );
}

test('accepts supported MIME types and inclusive size boundaries, preserving UTC timestamps', async ({
  page,
}) => {
  const values = ['image/jpeg', 'image/png', 'image/webp'].flatMap((mimeType) =>
    [1, 5 * 1024 * 1024].map((sizeBytes) => ({
      ...attachment,
      mimeType,
      sizeBytes,
    })),
  );
  expect(await parse(page, values)).toEqual(
    values.map((data) => ({ success: true, data })),
  );
});

test('requires every attachment metadata field', async ({ page }) => {
  const values = Object.keys(attachment).map((field) =>
    Object.fromEntries(
      Object.entries(attachment).filter(([key]) => key !== field),
    ),
  );
  expect(await parse(page, values)).toEqual(
    values.map(() => ({ success: false })),
  );
});

test('rejects invalid IDs, unsupported types, invalid sizes, and malformed timestamps', async ({
  page,
}) => {
  const values = [
    { ...attachment, id: 'invalid' },
    ...['image/svg+xml', 'application/pdf', 'IMAGE/PNG', 'image/jpg'].map(
      (mimeType) => ({ ...attachment, mimeType }),
    ),
    ...[0, -1, 1.5, 5 * 1024 * 1024 + 1, '128', null].map((sizeBytes) => ({
      ...attachment,
      sizeBytes,
    })),
    ...[
      'invalid',
      '2026-02-30T04:00:00Z',
      '2026-12-08',
      '2026-12-08T04:00:00',
      null,
    ].map((createdAt) => ({ ...attachment, createdAt })),
    null,
    [],
    'invalid',
  ];
  expect(await parse(page, values)).toEqual(
    values.map(() => ({ success: false })),
  );
});

test('accepts empty and populated lists, rejecting non-arrays and invalid list entries', async ({
  page,
}) => {
  const valid = [
    [],
    [attachment],
    [attachment, { ...attachment, mimeType: 'image/webp' }],
  ];
  const invalid = [
    attachment,
    null,
    {},
    [attachment, { ...attachment, sizeBytes: 0 }],
  ];
  expect(await parse(page, [...valid, ...invalid], true)).toEqual([
    ...valid.map((data) => ({ success: true, data })),
    ...invalid.map(() => ({ success: false })),
  ]);
});

test('strips unexpected internal metadata from the parsed response', async ({
  page,
}) => {
  const value = {
    ...attachment,
    bucket: 'fictional-private-bucket',
    objectPath: 'claims/fictional.png',
    signedUrl: 'https://example.invalid/fictional',
  };
  expect(await parse(page, [value])).toEqual([
    { success: true, data: attachment },
  ]);
});

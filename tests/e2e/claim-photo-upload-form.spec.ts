import { resolve } from 'node:path';
import { test, expect } from './helpers/auth-mock.js';

const uploadPath = '**/api/claims/*/attachments';
const uploadedAttachment = {
  id: '22222222-2222-4222-8222-222222222222',
  claimId: '11111111-1111-4111-8111-111111111111',
  mimeType: 'image/png',
  sizeBytes: 9,
  createdAt: '2026-12-08T04:00:00Z',
};

test.beforeEach(async ({ page }) => {
  const path = resolve(
    'tests/e2e/fixtures/claim-photo-upload-form-harness.tsx',
  ).replaceAll('\\', '/');
  await page.route('**/src/main.tsx*', (route) =>
    route.fulfill({
      contentType: 'application/javascript',
      body: `import ${JSON.stringify(`/@fs/${path}`)};`,
    }),
  );
  await page.route(uploadPath, (route) =>
    route.fulfill({ status: 201, json: uploadedAttachment }),
  );
  await page.goto('/');
});

test('labels the required single-file input, explains limits, and disables upload initially', async ({
  page,
}) => {
  const form = page.getByRole('form', {
    name: 'Upload claim photo',
    exact: true,
  });
  await expect(
    form.getByRole('heading', { name: 'Upload claim photo', exact: true }),
  ).toBeVisible();
  const input = form.getByLabel('Photo', { exact: true });
  await expect(input).toHaveAttribute('type', 'file');
  await expect(input).toHaveAttribute('name', 'file');
  await expect(input).toHaveAttribute(
    'accept',
    'image/jpeg,image/png,image/webp',
  );
  await expect(input).toHaveAttribute('required', '');
  await expect(input).not.toHaveAttribute('multiple');
  await expect(input).toHaveAccessibleDescription(
    'JPEG, PNG, or WebP. Maximum 5 MiB per photo.',
  );
  await expect(
    form.getByRole('button', { name: 'Upload photo', exact: true }),
  ).toBeDisabled();
});

for (const [mimeType, filename] of [
  ['image/jpeg', 'fictional.jpg'],
  ['image/png', 'fictional.png'],
  ['image/webp', 'fictional.webp'],
]) {
  test(`selects a ${mimeType} file and enables upload`, async ({ page }) => {
    await page.getByLabel('Photo', { exact: true }).setInputFiles({
      name: filename,
      mimeType,
      buffer: Buffer.from('fictional photo'),
    });
    await expect(
      page.getByText(`Selected photo: ${filename}`, { exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole('button', { name: 'Upload photo', exact: true }),
    ).toBeEnabled();
  });
}

test('replaces and clears the selected file', async ({ page }) => {
  const input = page.getByLabel('Photo', { exact: true });
  await input.setInputFiles({
    name: 'first.png',
    mimeType: 'image/png',
    buffer: Buffer.from('first'),
  });
  await input.setInputFiles({
    name: 'second.png',
    mimeType: 'image/png',
    buffer: Buffer.from('second'),
  });
  await expect(
    page.getByText('Selected photo: first.png', { exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByText('Selected photo: second.png', { exact: true }),
  ).toBeVisible();
  await input.setInputFiles([]);
  await expect(
    page.getByText('Selected photo: second.png', { exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByRole('button', { name: 'Upload photo', exact: true }),
  ).toBeDisabled();
});

test('renders an untrusted filename as text', async ({ page }) => {
  const name = '<img src=x onerror=alert(1)>.png';
  await page.getByLabel('Photo', { exact: true }).setInputFiles({
    name,
    mimeType: 'image/png',
    buffer: Buffer.from('fictional'),
  });
  await expect(
    page.getByText(`Selected photo: ${name}`, { exact: true }),
  ).toBeVisible();
  await expect(page.locator('img')).toHaveCount(0);
});

test('confirms upload once without navigating and blocks resubmission', async ({
  page,
}) => {
  const input = page.getByLabel('Photo', { exact: true });
  await input.setInputFiles({
    name: 'fictional.png',
    mimeType: 'image/png',
    buffer: Buffer.from('fictional'),
  });
  const originalUrl = page.url();
  await page.getByRole('button', { name: 'Upload photo', exact: true }).click();
  await expect(page).toHaveURL(originalUrl);
  await expect(
    page
      .getByRole('form', { name: 'Upload claim photo', exact: true })
      .getByRole('status'),
  ).toHaveText('Photo upload confirmed.');
  await expect(page.getByLabel('Upload confirmation count')).toHaveText('1');
  await expect(input).toBeDisabled();
  await expect(
    page.getByRole('button', { name: 'Upload photo', exact: true }),
  ).toBeDisabled();
  await expect(
    page.getByText('Selected photo: fictional.png', { exact: true }),
  ).toBeVisible();
  expect(
    await input.evaluate((element) =>
      Array.from(
        (element as HTMLInputElement).files ?? [],
        (file) => file.name,
      ),
    ),
  ).toEqual(['fictional.png']);
});

for (const { size, error } of [
  { size: 0, error: 'Choose a photo that is not empty.' },
  { size: 1, error: null },
  { size: 5 * 1024 * 1024 - 1, error: null },
  { size: 5 * 1024 * 1024, error: null },
  { size: 5 * 1024 * 1024 + 1, error: 'Photo must not exceed 5 MiB.' },
]) {
  test(`validates a selected ${size}-byte file before enabling upload`, async ({
    page,
  }) => {
    const input = page.getByLabel('Photo', { exact: true });
    await input.setInputFiles({
      name: 'fictional.png',
      mimeType: 'image/png',
      buffer: Buffer.alloc(size),
    });
    const button = page.getByRole('button', {
      name: 'Upload photo',
      exact: true,
    });
    if (error) {
      await expect(page.getByRole('alert')).toHaveText(error);
      await expect(input).toHaveAttribute('aria-invalid', 'true');
      await expect(input).toHaveAccessibleDescription(
        `JPEG, PNG, or WebP. Maximum 5 MiB per photo. ${error}`,
      );
      await expect(button).toBeDisabled();
    } else {
      await expect(page.getByRole('alert')).toHaveCount(0);
      await expect(input).toHaveAttribute('aria-invalid', 'false');
      await expect(button).toBeEnabled();
    }
  });
}

test('clears a size error when replaced by a valid photo', async ({ page }) => {
  const input = page.getByLabel('Photo', { exact: true });
  await input.setInputFiles({
    name: 'empty.png',
    mimeType: 'image/png',
    buffer: Buffer.alloc(0),
  });
  await expect(page.getByRole('alert')).toBeVisible();
  await input.setInputFiles({
    name: 'valid.png',
    mimeType: 'image/png',
    buffer: Buffer.from('fictional'),
  });
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expect(input).toHaveAttribute('aria-invalid', 'false');
  await expect(
    page.getByRole('button', { name: 'Upload photo', exact: true }),
  ).toBeEnabled();
});

test('clears a size error when the file selection is cleared', async ({
  page,
}) => {
  const input = page.getByLabel('Photo', { exact: true });
  await input.setInputFiles({
    name: 'empty.png',
    mimeType: 'image/png',
    buffer: Buffer.alloc(0),
  });
  await expect(page.getByRole('alert')).toBeVisible();
  await input.setInputFiles([]);
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expect(input).toHaveAttribute('aria-invalid', 'false');
  await expect(input).toHaveAccessibleDescription(
    'JPEG, PNG, or WebP. Maximum 5 MiB per photo.',
  );
  await expect(
    page.getByRole('button', { name: 'Upload photo', exact: true }),
  ).toBeDisabled();
});

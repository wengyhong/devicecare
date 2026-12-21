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

const previewPhoto = (name: string) => ({
  name,
  mimeType: 'image/png',
  buffer: Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jf1sAAAAASUVORK5CYII=',
    'base64',
  ),
});

test('previews multiple local selections and releases their URLs on replacement, clearing and successful upload', async ({
  page,
}) => {
  let uploads = 0;
  await page.route(uploadPath, (route) => {
    uploads++;
    return route.fulfill({ status: 201, json: uploadedAttachment });
  });
  const input = page.getByLabel('Photos', { exact: true });
  const previews = page.getByRole('group', {
    name: 'Selected photo previews',
    exact: true,
  });
  await input.setInputFiles([
    previewPhoto('first.png'),
    previewPhoto('second.png'),
  ]);
  await expect(previews.getByRole('img')).toHaveCount(2);
  const images = previews.locator('img');
  await expect
    .poll(() =>
      images.evaluateAll((elements) =>
        elements.every(
          (element) => (element as HTMLImageElement).naturalWidth === 1,
        ),
      ),
    )
    .toBe(true);
  const urls = await images.evaluateAll((elements) =>
    elements.map((element) => (element as HTMLImageElement).src),
  );
  const bounds = (await images.first().boundingBox())!;
  expect(bounds.width).toBe(64);
  expect(bounds.height).toBe(64);
  expect(uploads).toBe(0);
  await input.setInputFiles(previewPhoto('replacement.png'));
  await expect(previews.locator('img')).toHaveCount(1);
  const replacementUrl = (await previews.locator('img').getAttribute('src'))!;
  expect(urls).not.toContain(replacementUrl);
  expect(
    await page.evaluate(
      async (urls) =>
        Promise.all(
          urls.map(async (url) => {
            try {
              await fetch(url);
              return false;
            } catch {
              return true;
            }
          }),
        ),
      urls,
    ),
  ).toEqual([true, true]);
  await input.setInputFiles([]);
  await expect(previews).toHaveCount(0);
  expect(
    await page.evaluate(async (url) => {
      try {
        await fetch(url);
        return false;
      } catch {
        return true;
      }
    }, replacementUrl),
  ).toBe(true);
  await input.setInputFiles(previewPhoto('upload.png'));
  const uploadedUrl = (await previews.locator('img').getAttribute('src'))!;
  await page
    .getByRole('button', { name: 'Upload photos', exact: true })
    .click();
  await expect(page.getByLabel('Upload confirmation count')).toHaveText('1');
  await expect(previews).toHaveCount(0);
  await expect(input).toHaveValue('');
  expect(uploads).toBe(1);
  expect(
    await page.evaluate(async (url) => {
      try {
        await fetch(url);
        return false;
      } catch {
        return true;
      }
    }, uploadedUrl),
  ).toBe(true);
});

for (const action of ['Unmount form', 'Change claim', 'Change token']) {
  test(`releases local preview URLs after ${action}`, async ({ page }) => {
    await page
      .getByLabel('Photos', { exact: true })
      .setInputFiles(previewPhoto('fictional.png'));
    const preview = page.getByRole('img', {
      name: 'Selected photo 1',
      exact: true,
    });
    await expect(preview).toBeVisible();
    const url = (await preview.getAttribute('src'))!;
    await page.getByRole('button', { name: action, exact: true }).click();
    await expect(preview).toHaveCount(0);
    expect(
      await page.evaluate(async (url) => {
        try {
          await fetch(url);
          return false;
        } catch {
          return true;
        }
      }, url),
    ).toBe(true);
  });
}

test('shows a fallback for an unreadable selected image', async ({ page }) => {
  await page.getByLabel('Photos', { exact: true }).setInputFiles({
    name: 'broken.png',
    mimeType: 'image/png',
    buffer: Buffer.from('invalid image'),
  });
  await expect(
    page.getByRole('img', {
      name: 'Preview unavailable for selected photo 1',
      exact: true,
    }),
  ).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);
});

test.beforeEach(async ({ page }) => {
  const path = resolve(
    'tests/e2e/fixtures/claim-photo-upload-form-harness.tsx',
  ).replaceAll('\\', '/');
  await page.route('**/src/main.tsx*', (route) =>
    route.fulfill({
      contentType: 'application/javascript',
      body: `import ${JSON.stringify(`/@fs/${path.replace(/^\/+/, '')}`)};`,
    }),
  );
  await page.route(uploadPath, (route) =>
    route.fulfill({ status: 201, json: uploadedAttachment }),
  );
  await page.goto('/');
});

test('labels the required multiple-file picker and hides upload until a valid selection', async ({
  page,
}) => {
  const form = page.getByRole('form', {
    name: 'Upload claim photos',
    exact: true,
  });
  await expect(
    form.getByRole('heading', { name: 'Upload claim photos', exact: true }),
  ).toBeVisible();
  const input = form.getByLabel('Photos', { exact: true });
  await expect(input).toHaveAttribute('type', 'file');
  await expect(input).toHaveAttribute('name', 'file');
  await expect(input).toHaveAttribute(
    'accept',
    'image/jpeg,image/png,image/webp',
  );
  await expect(input).toHaveAttribute('required', '');
  await expect(input).toHaveAttribute('multiple', '');
  await expect(input).toHaveAccessibleDescription(
    'JPEG, PNG, or WebP. Maximum 5 MiB per photo.',
  );
  await expect(
    form.getByRole('button', { name: 'Upload photos', exact: true }),
  ).toHaveCount(0);
});

for (const [mimeType, filename] of [
  ['image/jpeg', 'fictional.jpg'],
  ['image/png', 'fictional.png'],
  ['image/webp', 'fictional.webp'],
]) {
  test(`selects a ${mimeType} file and shows upload`, async ({ page }) => {
    const input = page.getByLabel('Photos', { exact: true });
    await input.setInputFiles({
      name: filename,
      mimeType,
      buffer: Buffer.from('fictional photo'),
    });
    expect(
      await input.evaluate((element) =>
        Array.from(
          (element as HTMLInputElement).files ?? [],
          (file) => file.name,
        ),
      ),
    ).toEqual([filename]);
    await expect(
      page.getByRole('list', { name: 'Selected photos' }),
    ).toHaveCount(0);
    await expect(
      page.getByRole('button', { name: 'Upload photos', exact: true }),
    ).toBeEnabled();
  });
}

test('replaces and clears the selected file', async ({ page }) => {
  const input = page.getByLabel('Photos', { exact: true });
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
  expect(
    await input.evaluate((element) =>
      Array.from(
        (element as HTMLInputElement).files ?? [],
        (file) => file.name,
      ),
    ),
  ).toEqual(['second.png']);
  await input.setInputFiles([]);
  await expect(input).toHaveValue('');
  await expect(
    page.getByRole('button', { name: 'Upload photos', exact: true }),
  ).toHaveCount(0);
});

test('keeps an untrusted filename in the native picker without rendering markup', async ({
  page,
}) => {
  const name = '<img src=x onerror=alert(1)>.png';
  const input = page.getByLabel('Photos', { exact: true });
  await input.setInputFiles({
    name,
    mimeType: 'image/png',
    buffer: Buffer.from('fictional'),
  });
  expect(
    await input.evaluate(
      (element) => (element as HTMLInputElement).files?.[0]?.name,
    ),
  ).toBe(name);
  await expect(page.locator('img')).toHaveCount(0);
  await expect(page.getByRole('list', { name: 'Selected photos' })).toHaveCount(
    0,
  );
});

test('success clears the picker and selection, hides upload, and blocks duplicate submission', async ({
  page,
}) => {
  let calls = 0;
  await page.route(uploadPath, (route) => {
    calls++;
    return route.fulfill({ status: 201, json: uploadedAttachment });
  });
  const input = page.getByLabel('Photos', { exact: true });
  await input.setInputFiles({
    name: 'fictional.png',
    mimeType: 'image/png',
    buffer: Buffer.from('fictional'),
  });
  const originalUrl = page.url();
  await page
    .getByRole('button', { name: 'Upload photos', exact: true })
    .click();
  await expect(page.getByLabel('Upload confirmation count')).toHaveText('1');
  await expect(page).toHaveURL(originalUrl);
  await expect(input).toBeEnabled();
  await expect(input).toHaveValue('');
  expect(
    await input.evaluate(
      (element) => (element as HTMLInputElement).files?.length,
    ),
  ).toBe(0);
  const form = page.getByRole('form', {
    name: 'Upload claim photos',
    exact: true,
  });
  await expect(form.getByRole('status')).toHaveCount(0);
  await expect(
    form.getByRole('button', { name: 'Upload photos', exact: true }),
  ).toHaveCount(0);
  await expect(form.getByRole('list', { name: 'Selected photos' })).toHaveCount(
    0,
  );
  await form.evaluate((element) =>
    element.dispatchEvent(
      new Event('submit', { bubbles: true, cancelable: true }),
    ),
  );
  expect(calls).toBe(1);
});

for (const { size, error } of [
  { size: 0, error: 'Choose a photo that is not empty.' },
  { size: 1, error: null },
  { size: 5 * 1024 * 1024 - 1, error: null },
  { size: 5 * 1024 * 1024, error: null },
  { size: 5 * 1024 * 1024 + 1, error: 'Photo must not exceed 5 MiB.' },
]) {
  test(`validates a selected ${size}-byte file before showing upload`, async ({
    page,
  }) => {
    const input = page.getByLabel('Photos', { exact: true });
    await input.setInputFiles({
      name: 'fictional.png',
      mimeType: 'image/png',
      buffer: Buffer.alloc(size),
    });
    const button = page.getByRole('button', {
      name: 'Upload photos',
      exact: true,
    });
    if (error) {
      await expect(page.getByRole('alert')).toHaveText(error);
      await expect(input).toHaveAttribute('aria-invalid', 'true');
      await expect(input).toHaveAccessibleDescription(
        `JPEG, PNG, or WebP. Maximum 5 MiB per photo. ${error}`,
      );
      await expect(button).toHaveCount(0);
    } else {
      await expect(page.getByRole('alert')).toHaveCount(0);
      await expect(input).toHaveAttribute('aria-invalid', 'false');
      await expect(button).toBeEnabled();
    }
  });
}

test('clears a size error when replaced by a valid photo', async ({ page }) => {
  const input = page.getByLabel('Photos', { exact: true });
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
    page.getByRole('button', { name: 'Upload photos', exact: true }),
  ).toBeEnabled();
});

test('clears a size error when the file selection is cleared', async ({
  page,
}) => {
  const input = page.getByLabel('Photos', { exact: true });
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
    page.getByRole('button', { name: 'Upload photos', exact: true }),
  ).toHaveCount(0);
});

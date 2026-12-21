import { resolve } from 'node:path';
import { test, expect } from './helpers/auth-mock.js';

const api = '**/api/claims/*/attachments/*/access-url';
const imageUrl =
  'https://exampleproject.supabase.co/storage/v1/object/sign/fictional/photo.png?token=fictional';
const access = { url: imageUrl, expiresInSeconds: 60 };
const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jf1sAAAAASUVORK5CYII=',
  'base64',
);

test.beforeEach(async ({ page }) => {
  const path = resolve(
    'tests/e2e/fixtures/claim-photo-viewer-harness.tsx',
  ).replaceAll('\\', '/');
  await page.route('**/src/main.tsx*', (route) =>
    route.fulfill({
      contentType: 'application/javascript',
      body: `import ${JSON.stringify(`/@fs/${path.replace(/^\/+/, '')}`)};`,
    }),
  );
  await page.route(api, (route) => route.fulfill({ json: access }));
  await page.route(imageUrl, (route) =>
    route.fulfill({ contentType: 'image/png', body: png }),
  );
});

test('renders a private photo with descriptive alt text and no referrer', async ({
  page,
}) => {
  const referrers: (string | undefined)[] = [];
  await page.route(imageUrl, (route) => {
    referrers.push(route.request().headers().referer);
    return route.fulfill({ contentType: 'image/png', body: png });
  });
  await page.goto('/');
  const region = page.getByRole('region', { name: 'Claim photo', exact: true });
  await expect(
    region.getByRole('heading', { name: 'Claim photo', exact: true }),
  ).toBeVisible();
  const image = region.getByRole('img', {
    name: 'Device photo attached to this claim',
  });
  await expect(image).toBeVisible();
  await expect(image).toHaveAttribute('referrerpolicy', 'no-referrer');
  await expect
    .poll(() =>
      image.evaluate((element) => (element as HTMLImageElement).naturalWidth),
    )
    .toBe(1);
  expect(referrers.length).toBeGreaterThan(0);
  expect(referrers.every((value) => value === undefined)).toBe(true);
});

test('shows loading and disables reload until URL signing completes', async ({
  page,
}) => {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(api, async (route) => {
    await gate;
    await route.fulfill({ json: access }).catch(() => {});
  });
  await page.goto('/');
  await expect(
    page
      .getByRole('region', { name: 'Claim photo', exact: true })
      .getByRole('status'),
  ).toHaveText('Loading photo…');
  await expect(
    page.getByRole('button', { name: 'Reload photo', exact: true }),
  ).toBeDisabled();
  await expect(page.getByRole('img')).toHaveCount(0);
  release();
  await expect(page.getByRole('img')).toBeVisible();
});

for (const [status, message] of [
  [400, 'The claim or photo ID is invalid.'],
  [
    401,
    'Your session could not be verified. Please sign out and sign in again.',
  ],
  [403, 'You do not have permission to view this photo.'],
  [404, 'No photo was found in your permitted scope.'],
  [503, 'Unable to load photo. Please try again.'],
] as const) {
  test(`shows the ${status} message without rendering an image`, async ({
    page,
  }) => {
    await page.route(api, (route) => route.fulfill({ status }));
    await page.goto('/');
    await expect(page.getByRole('alert')).toHaveText(message);
    await expect(page.getByRole('img')).toHaveCount(0);
    await expect(
      page.getByRole('button', { name: 'Reload photo', exact: true }),
    ).toBeEnabled();
  });
}

test('reports image-download failure and recovers on manual reload even when the signed URL is unchanged', async ({
  page,
}) => {
  let imageFails = true;
  let signingCalls = 0;
  let imageCalls = 0;
  await page.route(api, (route) => {
    signingCalls++;
    return route.fulfill({ json: access });
  });
  await page.route(imageUrl, (route) => {
    imageCalls++;
    return imageFails
      ? route.abort('failed')
      : route.fulfill({ contentType: 'image/png', body: png });
  });
  await page.goto('/');
  await expect(page.getByRole('alert')).toHaveText(
    'The photo could not be displayed. Reload the photo to request fresh access.',
  );
  await expect(page.getByRole('img')).toHaveCount(0);
  const before = signingCalls;
  // Chromium may retry a failed network request. Check the download occurred,
  // then verify that manual reload makes another attempt and displays it.
  expect(imageCalls).toBeGreaterThan(0);
  const failedImageCalls = imageCalls;
  imageFails = false;
  const button = page.getByRole('button', {
    name: 'Reload photo',
    exact: true,
  });
  await button.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('img')).toBeVisible();
  await expect
    .poll(() =>
      page
        .getByRole('img')
        .evaluate((element) => (element as HTMLImageElement).naturalWidth),
    )
    .toBe(1);
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expect(page.getByLabel('Submission count')).toHaveText('0');
  expect(signingCalls).toBe(before + 1);
  expect(imageCalls).toBeGreaterThan(failedImageCalls);
});

test('recovers from a signing error using the reload button', async ({
  page,
}) => {
  let fail = true;
  await page.route(api, (route) =>
    fail ? route.fulfill({ status: 503 }) : route.fulfill({ json: access }),
  );
  await page.goto('/');
  await expect(page.getByRole('alert')).toBeVisible();
  fail = false;
  await page.getByRole('button', { name: 'Reload photo', exact: true }).click();
  await expect(page.getByRole('img')).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);
});

for (const button of ['Clear token', 'Clear claim', 'Clear photo']) {
  test(`${button} removes the photo viewer`, async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('img')).toBeVisible();
    await page.getByRole('button', { name: button, exact: true }).click();
    await expect(
      page.getByRole('region', { name: 'Claim photo', exact: true }),
    ).toHaveCount(0);
    await expect(page.getByRole('img')).toHaveCount(0);
  });
}

test('removes the previous image while a newly selected photo loads', async ({
  page,
}) => {
  await page.goto('/');
  await expect(page.getByRole('img')).toBeVisible();
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(api, async (route) => {
    await gate;
    await route.fulfill({ json: access });
  });
  await page.getByRole('button', { name: 'Change photo', exact: true }).click();
  await expect(
    page
      .getByRole('region', { name: 'Claim photo', exact: true })
      .getByRole('status'),
  ).toHaveText('Loading photo…');
  await expect(page.getByRole('img')).toHaveCount(0);
  release();
  await expect(page.getByRole('img')).toBeVisible();
});

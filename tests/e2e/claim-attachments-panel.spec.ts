import { resolve } from 'node:path';
import type { Page } from '@playwright/test';
import { test, expect } from './helpers/auth-mock.js';

const listPath = '**/api/claims/*/attachments';
const accessPath = '**/api/claims/*/attachments/*/access-url';
const photos = [
  {
    id: '22222222-2222-4222-8222-222222222222',
    mimeType: 'image/png',
    sizeBytes: 128,
    createdAt: '2026-12-08T23:30:00Z',
  },
  {
    id: '33333333-3333-4333-8333-333333333333',
    mimeType: 'image/webp',
    sizeBytes: 256,
    createdAt: '2026-12-07T04:00:00Z',
  },
];
const imageUrl =
  'https://exampleproject.supabase.co/storage/v1/object/sign/fictional/panel-photo.png?token=fictional';
const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jf1sAAAAASUVORK5CYII=',
  'base64',
);
function panel(page: Page) {
  return page.getByRole('region', { name: 'Claim photos', exact: true });
}
async function openPhoto(page: Page) {
  await page.goto('/');
  await expect(panel(page).getByRole('img')).toHaveCount(2);
  await panel(page)
    .getByRole('button', { name: 'View photo 1', exact: true })
    .click();
  await expect(page.getByRole('dialog').getByRole('img')).toBeVisible();
}
async function closePhoto(page: Page) {
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Close photo', exact: true })
    .click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
}
async function externalHarnessAction(page: Page, name: string) {
  // Simulate an auth/claim change arriving while the background is inert.
  await page
    .getByRole('button', { name, exact: true, includeHidden: true })
    .evaluate((element: HTMLButtonElement) => element.click());
}

test.beforeEach(async ({ page }) => {
  const path = resolve(
    'tests/e2e/fixtures/claim-attachments-panel-harness.tsx',
  ).replaceAll('\\', '/');
  await page.route('**/src/main.tsx*', (route) =>
    route.fulfill({
      contentType: 'application/javascript',
      body: `import ${JSON.stringify(`/@fs/${path.replace(/^\/+/, '')}`)};`,
    }),
  );
  await page.route(listPath, (route) => route.fulfill({ json: photos }));
  await page.route(accessPath, (route) =>
    route.fulfill({ json: { url: imageUrl, expiresInSeconds: 60 } }),
  );
  await page.route(imageUrl, (route) =>
    route.fulfill({
      headers: { 'Access-Control-Allow-Origin': '*' },
      contentType: 'image/png',
      body: png,
    }),
  );
});

test('loads authorised gallery thumbnails in server order with UTC metadata', async ({
  page,
}) => {
  let accessCalls = 0;
  await page.route(accessPath, (route) => {
    accessCalls++;
    return route.fulfill({ json: { url: imageUrl, expiresInSeconds: 60 } });
  });
  await page.goto('/');
  await expect(
    panel(page).getByRole('heading', { name: 'Claim photos', exact: true }),
  ).toBeVisible();
  const rows = panel(page)
    .getByRole('list', { name: 'Attached photos' })
    .getByRole('listitem');
  await expect(rows).toHaveCount(2);
  await expect(rows.nth(0)).toContainText('image/png');
  await expect(rows.nth(0)).toContainText('128 bytes');
  await expect(rows.nth(0).locator('time')).toHaveText('2026-12-08');
  await expect(rows.nth(0).locator('time')).toHaveAttribute(
    'datetime',
    photos[0].createdAt,
  );
  await expect(rows.nth(1)).toContainText('image/webp');
  await expect(rows.nth(1).locator('time')).toHaveText('2026-12-07');
  await expect(panel(page).getByRole('img')).toHaveCount(2);
  await expect.poll(() => accessCalls).toBeGreaterThanOrEqual(2);
});

test('opens one full-size photo at a time with fresh access and keyboard focus return', async ({
  page,
}) => {
  const calls: string[] = [];
  await page.route(accessPath, (route) => {
    calls.push(route.request().url());
    return route.fulfill({ json: { url: imageUrl, expiresInSeconds: 60 } });
  });
  await page.goto('/');
  await expect(panel(page).getByRole('img')).toHaveCount(2);
  const first = panel(page).getByRole('button', {
    name: 'View photo 1',
    exact: true,
  });
  const before = calls.length;
  await first.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog').getByRole('img')).toBeVisible();
  expect(calls.length).toBeGreaterThan(before);
  expect(
    calls
      .slice(before)
      .every((url) => url.includes(`/${photos[0].id}/access-url`)),
  ).toBe(true);
  await closePhoto(page);
  await expect(first).toBeFocused();
  const second = panel(page).getByRole('button', {
    name: 'View photo 2',
    exact: true,
  });
  const secondBefore = calls.length;
  await second.click();
  await expect(page.getByRole('dialog')).toHaveAccessibleName('Photo 2 of 2');
  await expect(page.getByRole('dialog').getByRole('img')).toBeVisible();
  expect(
    calls
      .slice(secondBefore)
      .every((url) => url.includes(`/${photos[1].id}/access-url`)),
  ).toBe(true);
  await closePhoto(page);
  await expect(page.getByLabel('Submission count')).toHaveText('0');
});

test('reloads on external notifications and manual refresh without refetching for unrelated parent updates', async ({
  page,
}) => {
  let calls = 0;
  let current = [photos[0]];
  await page.route(listPath, (route) => {
    calls++;
    return route.fulfill({ json: current });
  });
  await page.goto('/');
  await expect(panel(page).getByRole('listitem')).toHaveCount(1);
  const before = calls;
  current = photos;
  await page
    .getByRole('button', { name: 'Notify uploaded photo', exact: true })
    .click();
  await expect(panel(page).getByRole('listitem')).toHaveCount(2);
  expect(calls).toBe(before + 1);

  await page
    .getByRole('button', { name: 'Re-render parent', exact: true })
    .click();
  await expect(page.getByLabel('Parent update count')).toHaveText('1');
  expect(calls).toBe(before + 1);

  current = [photos[1]];
  await panel(page)
    .getByRole('button', { name: 'Refresh photos', exact: true })
    .click();
  await expect(panel(page).getByRole('listitem')).toHaveCount(1);
  await expect(panel(page).getByRole('listitem')).toContainText('image/webp');
  expect(calls).toBe(before + 2);

  current = photos;
  await page
    .getByRole('button', { name: 'Notify uploaded photo', exact: true })
    .click();
  await expect(panel(page).getByRole('listitem')).toHaveCount(2);
  expect(calls).toBe(before + 3);
});

test('shows an empty list without a viewer', async ({ page }) => {
  await page.route(listPath, (route) => route.fulfill({ json: [] }));
  await page.goto('/');
  await expect(panel(page).getByRole('status')).toHaveText(
    'No photos attached.',
  );
  await expect(panel(page).getByRole('list')).toHaveCount(0);
  await expect(panel(page).getByRole('img')).toHaveCount(0);
});

test('shows loading with refresh disabled', async ({ page }) => {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(listPath, async (route) => {
    await gate;
    await route.fulfill({ json: photos }).catch(() => {});
  });
  await page.goto('/');
  await expect(panel(page).getByRole('status')).toHaveText(
    'Loading claim photos…',
  );
  await expect(
    panel(page).getByRole('button', { name: 'Refresh photos', exact: true }),
  ).toBeDisabled();
  release();
  await expect(panel(page).getByRole('listitem')).toHaveCount(2);
});

for (const [status, message] of [
  [400, 'The claim ID is invalid.'],
  [
    401,
    'Your session could not be verified. Please sign out and sign in again.',
  ],
  [403, "You do not have permission to view this claim's photos."],
  [404, 'No claim was found in your permitted scope.'],
  [503, 'Unable to load claim photos. Please try again.'],
] as const) {
  test(`reports list error ${status} without a viewer`, async ({ page }) => {
    await page.route(listPath, (route) => route.fulfill({ status }));
    await page.goto('/');
    await expect(panel(page).getByRole('alert')).toHaveText(message);
    await expect(panel(page).getByRole('img')).toHaveCount(0);
  });
}

test('refresh replaces the gallery after a photo is removed', async ({
  page,
}) => {
  await openPhoto(page);
  await closePhoto(page);
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(listPath, async (route) => {
    await gate;
    await route.fulfill({ json: [photos[1]] });
  });
  await panel(page)
    .getByRole('button', { name: 'Refresh photos', exact: true })
    .click();
  await expect(panel(page).getByRole('status')).toHaveText(
    'Loading claim photos…',
  );
  await expect(panel(page).getByRole('img')).toHaveCount(0);
  release();
  await expect(panel(page).getByRole('listitem')).toHaveCount(1);
  await expect(
    panel(page).getByRole('region', { name: 'Claim photo', exact: true }),
  ).toHaveCount(0);
  await expect(page.getByLabel('Submission count')).toHaveText('0');
});

test('refresh reloads thumbnails without reopening a dismissed photo', async ({
  page,
}) => {
  await openPhoto(page);
  await closePhoto(page);
  await panel(page)
    .getByRole('button', { name: 'Refresh photos', exact: true })
    .click();
  await expect(panel(page).getByRole('img')).toHaveCount(2);
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('a failed refresh hides the previously selected photo', async ({
  page,
}) => {
  await openPhoto(page);
  await closePhoto(page);
  await page.route(listPath, (route) => route.fulfill({ status: 403 }));
  await panel(page)
    .getByRole('button', { name: 'Refresh photos', exact: true })
    .click();
  await expect(panel(page).getByRole('alert')).toHaveText(
    "You do not have permission to view this claim's photos.",
  );
  await expect(panel(page).getByRole('img')).toHaveCount(0);
});

test('changing claims hides the old viewer and does not select a different claim photo automatically', async ({
  page,
}) => {
  await openPhoto(page);
  await page.route(listPath, (route) => route.fulfill({ json: [photos[1]] }));
  await externalHarnessAction(page, 'Change claim');
  await expect(panel(page).getByRole('listitem')).toHaveCount(1);
  await expect(panel(page).getByRole('img')).toHaveCount(1);
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

for (const button of ['Clear token', 'Clear claim']) {
  test(`${button} removes the panel and selected photo`, async ({ page }) => {
    await openPhoto(page);
    await externalHarnessAction(page, button);
    await expect(panel(page)).toHaveCount(0);
    await expect(page.getByRole('img')).toHaveCount(0);
    await expect(page.getByRole('dialog')).toHaveCount(0);
    expect(await page.evaluate(() => document.body.style.overflow)).not.toBe(
      'hidden',
    );
  });
}

test('Escape dismisses the popup, restores focus, and restores the previous scroll setting', async ({
  page,
}) => {
  await page.goto('/');
  await page.evaluate(() => {
    document.body.style.overflow = 'scroll';
  });
  const trigger = panel(page).getByRole('button', {
    name: 'View photo 1',
    exact: true,
  });
  await trigger.click();
  await expect(page.getByRole('dialog').getByRole('img')).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Close photo', exact: true }),
  ).toBeFocused();
  expect(await page.evaluate(() => document.body.style.overflow)).toBe(
    'hidden',
  );
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(trigger).toBeFocused();
  expect(await page.evaluate(() => document.body.style.overflow)).toBe(
    'scroll',
  );
});

test('Tab stays in the popup and clicking its backdrop closes it', async ({
  page,
}) => {
  await openPhoto(page);
  const dialog = page.getByRole('dialog');
  for (let index = 0; index < 5; index++) {
    await page.keyboard.press('Tab');
    expect(
      await dialog.evaluate((element) =>
        element.contains(document.activeElement),
      ),
    ).toBe(true);
  }
  await page.mouse.click(1, 1);
  await expect(dialog).toHaveCount(0);
  await expect(
    panel(page).getByRole('button', { name: 'View photo 1', exact: true }),
  ).toBeFocused();
});

test('a loaded thumbnail cannot bypass a new denial when opening the full-size photo', async ({
  page,
}) => {
  await page.goto('/');
  await expect(panel(page).getByRole('img')).toHaveCount(2);
  await page.route(accessPath, (route) => route.fulfill({ status: 403 }));
  await panel(page)
    .getByRole('button', { name: 'View photo 1', exact: true })
    .click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('alert')).toHaveText(
    'You do not have permission to view this photo.',
  );
  await expect(dialog.getByRole('img')).toHaveCount(0);
  await page.route(accessPath, (route) =>
    route.fulfill({ json: { url: imageUrl, expiresInSeconds: 60 } }),
  );
  await dialog.getByRole('button', { name: 'Reload photo' }).click();
  await expect(dialog.getByRole('img')).toBeVisible();
});

test('an expired download can be retried with fresh access while the gallery remains available', async ({
  page,
}) => {
  await page.goto('/');
  await expect(panel(page).getByRole('img')).toHaveCount(2);
  const expiredUrl = imageUrl + '&expired=true';
  const freshUrl = imageUrl + '&fresh=true';
  await page.route(expiredUrl, (route) =>
    route.fulfill({
      status: 400,
      headers: { 'Access-Control-Allow-Origin': '*' },
    }),
  );
  await page.route(freshUrl, (route) =>
    route.fulfill({
      headers: { 'Access-Control-Allow-Origin': '*' },
      contentType: 'image/png',
      body: png,
    }),
  );
  await page.route(accessPath, (route) =>
    route.fulfill({ json: { url: expiredUrl, expiresInSeconds: 60 } }),
  );
  await panel(page)
    .getByRole('button', { name: 'View photo 1', exact: true })
    .click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('img')).toBeVisible();
  await dialog.getByRole('button', { name: 'Reload photo' }).click();
  await expect(dialog.getByRole('alert')).toContainText(
    'The photo could not be displayed.',
  );
  await page.route(accessPath, (route) =>
    route.fulfill({ json: { url: freshUrl, expiresInSeconds: 60 } }),
  );
  await dialog.getByRole('button', { name: 'Reload photo' }).click();
  await expect(dialog.getByRole('img')).toBeVisible();
  await expect(dialog.getByRole('img')).toHaveAttribute('src', /^blob:/);
  await closePhoto(page);
  await expect(panel(page).getByRole('img')).toHaveCount(2);
});

async function largePhoto(page: Page) {
  // A generated fictional fixture gives the popup real image dimensions for sizing checks.
  const encoded = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 1600;
    canvas.height = 1000;
    const context = canvas.getContext('2d')!;
    context.fillStyle = '#f3eee6';
    context.fillRect(0, 0, 1600, 1000);
    context.fillStyle = '#292524';
    context.fillRect(600, 100, 400, 770);
    context.fillStyle = '#b45309';
    context.fillRect(630, 160, 340, 610);
    context.fillStyle = '#fff';
    context.font = '28px sans-serif';
    context.fillText('Fictional device', 650, 450);
    return canvas.toDataURL('image/png').split(',')[1];
  });
  return Buffer.from(encoded, 'base64');
}

test('buttons and arrow keys navigate in server order without wrapping or closing the popup', async ({
  page,
}) => {
  await openPhoto(page);
  const dialog = page.getByRole('dialog');
  const previous = dialog.getByRole('button', {
    name: 'Previous',
    exact: true,
  });
  const next = dialog.getByRole('button', { name: 'Next', exact: true });
  await expect(previous).toBeDisabled();
  await expect(next).toBeEnabled();
  await page.keyboard.press('ArrowLeft');
  await expect(dialog).toHaveAccessibleName('Photo 1 of 2');
  await next.click();
  await expect(dialog).toHaveAccessibleName('Photo 2 of 2');
  await expect(dialog.getByRole('img')).toBeVisible();
  await expect(next).toBeDisabled();
  await expect(previous).toBeEnabled();
  await page.keyboard.press('ArrowRight');
  await expect(dialog).toHaveAccessibleName('Photo 2 of 2');
  await previous.click();
  await expect(dialog).toHaveAccessibleName('Photo 1 of 2');
  await page.keyboard.press('ArrowRight');
  await expect(dialog).toHaveAccessibleName('Photo 2 of 2');
  await page.keyboard.press('ArrowLeft');
  await expect(dialog).toHaveAccessibleName('Photo 1 of 2');
  expect(await page.evaluate(() => document.body.style.overflow)).toBe(
    'hidden',
  );
  await closePhoto(page);
  await expect(
    panel(page).getByRole('button', { name: 'View photo 1', exact: true }),
  ).toBeFocused();
  await expect(page.getByLabel('Submission count')).toHaveText('0');
});

test('a single photo disables both navigation buttons and ignores modified arrows', async ({
  page,
}) => {
  await page.route(listPath, (route) => route.fulfill({ json: [photos[0]] }));
  await page.goto('/');
  await panel(page)
    .getByRole('button', { name: 'View photo 1', exact: true })
    .click();
  const dialog = page.getByRole('dialog');
  await expect(
    dialog.getByRole('button', { name: 'Previous', exact: true }),
  ).toBeDisabled();
  await expect(
    dialog.getByRole('button', { name: 'Next', exact: true }),
  ).toBeDisabled();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Control+ArrowLeft');
  await expect(dialog).toHaveAccessibleName('Photo 1 of 1');
});

test('downloaded bytes are reused across navigation, reopening, metadata refresh and renewed signed URLs', async ({
  page,
}) => {
  let downloads = 0;
  let signatures = 0;
  await page.route(imageUrl + '*', (route) => {
    downloads++;
    return route.fulfill({
      headers: { 'Access-Control-Allow-Origin': '*' },
      contentType: 'image/png',
      body: png,
    });
  });
  await page.route(accessPath, (route) =>
    route.fulfill({
      json: {
        url: imageUrl + `&signature=${++signatures}`,
        expiresInSeconds: 60,
      },
    }),
  );
  await openPhoto(page);
  expect(downloads).toBe(2);
  const before = signatures;
  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('dialog').getByRole('img')).toBeVisible();
  await page.keyboard.press('ArrowLeft');
  await expect(page.getByRole('dialog').getByRole('img')).toBeVisible();
  await closePhoto(page);
  await panel(page)
    .getByRole('button', { name: 'View photo 1', exact: true })
    .click();
  await expect(page.getByRole('dialog').getByRole('img')).toBeVisible();
  expect(signatures).toBeGreaterThan(before);
  expect(downloads).toBe(2);
  await closePhoto(page);
  await panel(page)
    .getByRole('button', { name: 'Refresh photos', exact: true })
    .click();
  await expect(panel(page).getByRole('img')).toHaveCount(2);
  expect(downloads).toBe(2);
  await panel(page)
    .getByRole('button', { name: 'View photo 1', exact: true })
    .click();
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Reload photo', exact: true })
    .click();
  await expect(page.getByRole('dialog').getByRole('img')).toBeVisible();
  expect(downloads).toBe(3);
});

test('a changed session discards cached photo bytes and releases displayed object URLs', async ({
  page,
}) => {
  let downloads = 0;
  await page.route(imageUrl, (route) => {
    downloads++;
    return route.fulfill({
      headers: { 'Access-Control-Allow-Origin': '*' },
      contentType: 'image/png',
      body: png,
    });
  });
  await openPhoto(page);
  const oldUrl = await page
    .getByRole('dialog')
    .getByRole('img')
    .getAttribute('src');
  await externalHarnessAction(page, 'Change token');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(panel(page).getByRole('img')).toHaveCount(2);
  expect(downloads).toBe(4);
  expect(
    await page.evaluate(async (url) => {
      try {
        await fetch(url!);
        return false;
      } catch {
        return true;
      }
    }, oldUrl),
  ).toBe(true);
});

test('fit-to-screen and actual-size views use the original image without another signing request', async ({
  page,
}) => {
  const large = await largePhoto(page);
  let reads = 0;
  await page.route(imageUrl, (route) =>
    route.fulfill({
      headers: { 'Access-Control-Allow-Origin': '*' },
      contentType: 'image/png',
      body: large,
    }),
  );
  await page.route(accessPath, (route) => {
    reads++;
    return route.fulfill({ json: { url: imageUrl, expiresInSeconds: 60 } });
  });
  await openPhoto(page);
  const dialog = page.getByRole('dialog');
  const image = dialog.getByRole('img');
  await expect
    .poll(() =>
      image.evaluate((element) => (element as HTMLImageElement).naturalWidth),
    )
    .toBe(1600);
  expect((await image.boundingBox())!.width).toBeLessThan(1600);
  const before = reads;
  await dialog
    .getByRole('button', { name: 'Actual size', exact: true })
    .click();
  await expect.poll(async () => (await image.boundingBox())!.width).toBe(1600);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
  await dialog
    .getByRole('button', { name: 'Fit to screen', exact: true })
    .click();
  expect((await image.boundingBox())!.width).toBeLessThan(1600);
  expect(reads).toBe(before);
});

for (const width of [375, 1280]) {
  test(`gallery thumbnails and the popup fit ${width}px`, async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width, height: 900 });
    const large = await largePhoto(page);
    const items = Array.from({ length: 6 }, (_, index) => ({
      ...photos[0],
      id: `90000000-0000-4000-8000-${String(index).padStart(12, '0')}`,
    }));
    await page.route(listPath, (route) => route.fulfill({ json: items }));
    await page.route(imageUrl, (route) =>
      route.fulfill({
        headers: { 'Access-Control-Allow-Origin': '*' },
        contentType: 'image/png',
        body: large,
      }),
    );
    await page.goto('/');
    await expect(panel(page).getByRole('img')).toHaveCount(6);
    const tiles = panel(page).getByRole('listitem');
    const first = (await tiles.nth(0).boundingBox())!;
    const nextRow = (await tiles.nth(width === 375 ? 2 : 4).boundingBox())!;
    expect(nextRow.y).toBeGreaterThan(first.y);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
    await page.screenshot({
      path: testInfo.outputPath(`gallery-${width}.png`),
      fullPage: true,
    });
    await panel(page)
      .getByRole('button', { name: 'View photo 1', exact: true })
      .click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByRole('img')).toBeVisible();
    const bounds = (await dialog.boundingBox())!;
    expect(bounds.x).toBeGreaterThanOrEqual(0);
    expect(bounds.x + bounds.width).toBeLessThanOrEqual(width);
    await page.screenshot({
      path: testInfo.outputPath(`photo-popup-${width}.png`),
    });
  });
}

test('a long gallery requests private previews only as thumbnails approach the viewport', async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 600 });
  const items = Array.from({ length: 30 }, (_, index) => ({
    ...photos[0],
    id: `90000000-0000-4000-8000-${String(index).padStart(12, '0')}`,
  }));
  const requests: string[] = [];
  await page.route(listPath, (route) => route.fulfill({ json: items }));
  await page.route(accessPath, (route) => {
    requests.push(route.request().url());
    return route.fulfill({ json: { url: imageUrl, expiresInSeconds: 60 } });
  });
  await page.goto('/');
  await expect(panel(page).getByRole('listitem')).toHaveCount(30);
  await expect(
    panel(page).getByRole('listitem').first().getByRole('img'),
  ).toBeVisible();
  expect(requests.some((url) => url.includes(items[29].id))).toBe(false);
  await panel(page)
    .getByRole('button', { name: 'View photo 30', exact: true })
    .scrollIntoViewIfNeeded();
  await expect(
    panel(page).getByRole('listitem').last().getByRole('img'),
  ).toBeVisible();
  expect(requests.some((url) => url.includes(items[29].id))).toBe(true);
});

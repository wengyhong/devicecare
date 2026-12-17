import type { Page } from '@playwright/test';
import {
  test,
  expect,
  signIn,
  fictionalClaimDetails,
  fictionalStaff,
} from './helpers/auth-mock.js';

const photo = {
  id: '88888888-8888-4888-8888-888888888888',
  mimeType: 'image/png',
  sizeBytes: 128,
  createdAt: '2026-12-08T04:00:00Z',
};
const imageUrl =
  'https://devicecaretest.supabase.co/storage/v1/object/sign/fictional/photo.png?token=fictional';
const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jf1sAAAAASUVORK5CYII=',
  'base64',
);
function details(page: Page) {
  return page.getByRole('region', { name: 'Claim details', exact: true });
}
function photos(page: Page) {
  return details(page).getByRole('region', {
    name: 'Claim photos',
    exact: true,
  });
}
async function open(page: Page) {
  await signIn(page, '/claims');
  await page
    .getByRole('region', { name: 'Claims', exact: true })
    .getByRole('button', { name: fictionalClaimDetails.id, exact: true })
    .click();
}

test('does not request attachments or signed access until claim details are opened', async ({
  page,
  services,
}) => {
  await signIn(page, '/claims');
  await expect(
    page
      .getByRole('region', { name: 'Claims', exact: true })
      .getByRole('button', { name: fictionalClaimDetails.id, exact: true }),
  ).toBeVisible();
  expect(services.attachmentListCalls).toEqual([]);
  expect(services.photoAccessCalls).toEqual([]);
});

test('opens an empty photos panel with the loaded claim and session token', async ({
  page,
  services,
}) => {
  const keyWarnings: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'error' && message.text().includes('same key')) {
      keyWarnings.push(message.text());
    }
  });
  await open(page);
  await expect(photos(page).getByRole('status')).toHaveText(
    'No photos attached.',
  );
  expect(services.attachmentListCalls.length).toBeGreaterThan(0);
  expect(
    services.attachmentListCalls.every(
      (call) =>
        call.url ===
          `http://127.0.0.1:3002/api/claims/${fictionalClaimDetails.id}/attachments` &&
        call.authorization === `Bearer ${services.session.access_token}` &&
        call.method === 'GET',
    ),
  ).toBe(true);
  expect(services.photoAccessCalls).toEqual([]);
  expect(keyWarnings).toEqual([]);
});

test('closing details removes photos while revisiting the claim reuses session-cached bytes', async ({
  page,
  services,
}) => {
  let downloads = 0;
  services.getClaimAttachments = (route) => route.fulfill({ json: [photo] });
  services.getPhotoAccessUrl = (route) =>
    route.fulfill({ json: { url: imageUrl, expiresInSeconds: 60 } });
  await page.route(imageUrl, (route) => {
    downloads++;
    return route.fulfill({
      headers: { 'Access-Control-Allow-Origin': '*' },
      contentType: 'image/png',
      body: png,
    });
  });
  await open(page);
  await photos(page)
    .getByRole('button', { name: 'View photo 1', exact: true })
    .click();
  await expect(page.getByRole('dialog').getByRole('img')).toBeVisible();
  expect(services.photoAccessCalls.length).toBeGreaterThan(0);
  expect(
    services.photoAccessCalls.every(
      (call) =>
        call.url ===
          `http://127.0.0.1:3002/api/claims/${fictionalClaimDetails.id}/attachments/${photo.id}/access-url` &&
        call.authorization === `Bearer ${services.session.access_token}` &&
        call.method === 'GET',
    ),
  ).toBe(true);
  await page.getByRole('button', { name: 'Close photo', exact: true }).click();
  await details(page)
    .getByRole('button', { name: 'Back from claim details', exact: true })
    .click();
  await expect(details(page)).toHaveCount(0);
  await expect(page.getByRole('img')).toHaveCount(0);
  expect(downloads).toBe(1);
  const before = services.photoAccessCalls.length;
  await page
    .getByRole('region', { name: 'Claims', exact: true })
    .getByRole('button', { name: fictionalClaimDetails.id, exact: true })
    .click();
  await photos(page)
    .getByRole('button', { name: 'View photo 1', exact: true })
    .click();
  await expect(page.getByRole('dialog').getByRole('img')).toBeVisible();
  expect(services.photoAccessCalls.length).toBeGreaterThan(before);
  expect(downloads).toBe(1);
});

test('shows photos for support staff viewing a resolved claim', async ({
  page,
  services,
}) => {
  services.staff = (route) =>
    route.fulfill({ json: { ...fictionalStaff, role: 'SUPPORT_STAFF' } });
  services.getClaimDetails = (route) =>
    route.fulfill({
      json: {
        ...fictionalClaimDetails,
        status: 'RESOLVED',
        resolvedAt: '2026-12-08T04:00:00Z',
      },
    });
  services.getClaimAttachments = (route) => route.fulfill({ json: [photo] });
  await open(page);
  await expect(
    photos(page).getByRole('button', { name: 'View photo 1', exact: true }),
  ).toBeVisible();
});

test('keeps claim details usable when photo access is denied', async ({
  page,
  services,
}) => {
  services.getClaimAttachments = (route) => route.fulfill({ status: 403 });
  await open(page);
  await expect(photos(page).getByRole('alert')).toHaveText(
    "You do not have permission to view this claim's photos.",
  );
  await expect(
    details(page).getByRole('button', { name: 'Refresh details', exact: true }),
  ).toBeEnabled();
  await expect(
    details(page).getByRole('region', { name: 'Claim history', exact: true }),
  ).toBeVisible();
  expect(services.photoAccessCalls).toEqual([]);
});

test('does not mount photos when claim details cannot be loaded', async ({
  page,
  services,
}) => {
  services.getClaimDetails = (route) => route.fulfill({ status: 404 });
  await open(page);
  await expect(details(page).getByRole('alert')).toHaveText(
    'No claim was found in your permitted scope.',
  );
  await expect(photos(page)).toHaveCount(0);
  expect(services.attachmentListCalls).toEqual([]);
});

import type { Page } from '@playwright/test';
import {
  test,
  expect,
  signIn,
  fictionalClaimDetails,
} from './helpers/auth-mock.js';

const endpoint = `http://127.0.0.1:3002/api/claims/${fictionalClaimDetails.id}/summary`;
const data = {
  mode: 'mock',
  summary: {
    overview: 'Mock summary. Current status: Submitted.',
    keyEvents: ['Claim submitted.'],
    outstandingAction: 'Await warehouse assessment.',
  },
};
const details = (page: Page) =>
  page.getByRole('region', { name: 'Claim details', exact: true });
const summary = (page: Page) =>
  details(page).getByRole('region', { name: 'Claim summary' });

async function openClaim(page: Page) {
  await signIn(page, '/claims');
  await page
    .getByRole('region', { name: 'Claims', exact: true })
    .getByRole('button', { name: fictionalClaimDetails.id, exact: true })
    .click();
}

test('generates from the claim-details screen using the current session, then clears the result on refresh', async ({
  page,
  services,
}, testInfo) => {
  let calls = 0;
  await page.route(endpoint, (route) => {
    calls++;
    expect(route.request().method()).toBe('POST');
    expect(route.request().headers().authorization).toBe(
      `Bearer ${services.session.access_token}`,
    );
    return route.fulfill({ json: data });
  });
  await openClaim(page);
  await expect(
    summary(page).getByRole('button', { name: 'Generate summary' }),
  ).toBeVisible();
  const titleBounds = (await details(page)
    .getByRole('heading', { name: 'Claim details', exact: true })
    .boundingBox())!;
  const triggerBounds = (await summary(page)
    .getByRole('button', { name: 'Generate summary' })
    .boundingBox())!;
  expect(triggerBounds.x).toBeGreaterThan(titleBounds.x + titleBounds.width);
  expect(calls).toBe(0);
  await summary(page).getByRole('button').click();
  await expect(
    page
      .getByRole('dialog', { name: 'Claim summary', exact: true })
      .getByText(data.summary.overview, { exact: true }),
  ).toBeVisible();
  await page.screenshot({
    path: testInfo.outputPath('claim-summary-window.png'),
  });
  services.getClaimDetails = (route) =>
    route.fulfill({
      json: {
        ...fictionalClaimDetails,
        version: fictionalClaimDetails.version + 1,
      },
    });
  await details(page).getByRole('button', { name: 'Refresh details' }).click();
  await expect(
    summary(page).getByRole('button', { name: 'Generate summary' }),
  ).toBeVisible();
  await expect(
    page
      .getByRole('dialog', { name: 'Claim summary', exact: true })
      .getByText(data.summary.overview, { exact: true }),
  ).toHaveCount(0);
  expect(calls).toBe(1);
});

test('hides summary generation when the claim cannot be loaded', async ({
  page,
  services,
}) => {
  services.getClaimDetails = (route) => route.fulfill({ status: 404 });
  await openClaim(page);
  await expect(details(page).getByRole('alert')).toBeVisible();
  await expect(summary(page)).toHaveCount(0);
});

test('keeps claim details usable when summary generation fails', async ({
  page,
}) => {
  await page.route(endpoint, (route) => route.fulfill({ status: 503 }));
  await openClaim(page);
  await summary(page).getByRole('button').click();
  await expect(
    page
      .getByRole('dialog', { name: 'Claim summary', exact: true })
      .getByRole('alert'),
  ).toHaveText('Unable to generate the claim summary. Please try again.');
  await expect(details(page)).toContainText(
    fictionalClaimDetails.purchase.device.serialNumber,
  );
  await details(page)
    .getByRole('button', { name: 'Back from claim details' })
    .click();
  await expect(details(page)).toHaveCount(0);
});

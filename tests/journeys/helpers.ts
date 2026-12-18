import { expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { loadJourneyConfiguration } from '../../apps/api/test/journeys/journey-configuration.js';
import type { JourneyAccount } from '../../apps/api/test/journeys/journey-configuration.js';
import { readJourneyManifest } from '../../apps/api/test/journeys/journey-manifest.js';

export const fixtures = () => readJourneyManifest(process.cwd());
export const details = (page: Page) =>
  page.getByRole('region', { name: 'Claim details', exact: true });
export const facts = (page: Page) =>
  details(page).getByRole('group', { name: 'Claim facts', exact: true });

export async function signIn(page: Page, account: JourneyAccount) {
  const credentials = loadJourneyConfiguration(process.cwd()).accounts[account];
  await page.goto('/sign-in');
  await page.getByLabel('Email', { exact: true }).fill(credentials.email);
  await page.getByLabel('Password', { exact: true }).fill(credentials.password);
  const response = page.waitForResponse((response) =>
    response.url().endsWith('/api/auth/me'),
  );
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  const access = await response;
  expect(access.status()).toBe(200);
  await expect(
    page.getByRole('button', { name: 'Sign out', exact: true }),
  ).toBeVisible();
  return access.request().headers().authorization;
}

export async function signOut(page: Page) {
  await page.getByRole('button', { name: 'Sign out', exact: true }).click();
  await expect(page.getByLabel('Email', { exact: true })).toBeVisible();
}

export async function openClaim(page: Page, claimId: string) {
  await page.goto(`/claims/${claimId}`);
  await expect(facts(page)).toBeVisible();
}

export async function submitWarrantyClaim(page: Page) {
  await signIn(page, 'store1');
  await page.getByRole('link', { name: 'Devices', exact: true }).click();
  const registration = page.getByRole('form', {
    name: 'Register device',
    exact: true,
  });
  const serial = `JOURNEY-${randomUUID()}`;
  await registration
    .getByLabel('Store', { exact: true })
    .selectOption(fixtures().stores.store1.id);
  await registration.getByLabel('Serial number', { exact: true }).fill(serial);
  await registration
    .getByLabel('Brand', { exact: true })
    .fill('Fictional Journey Devices');
  await registration.getByLabel('Model', { exact: true }).fill('Journey Phone');
  await registration
    .getByLabel('Purchase date', { exact: true })
    .fill(new Date().toISOString().slice(0, 10));
  await registration.getByLabel('Warranty months', { exact: true }).fill('12');
  const registered = page.waitForResponse(
    (response) =>
      response.url().endsWith('/api/devices') &&
      response.request().method() === 'POST',
  );
  await registration
    .getByRole('button', { name: 'Register device', exact: true })
    .click();
  expect((await registered).status()).toBe(201);
  await expect(registration.getByRole('status')).toContainText(
    'registered successfully',
  );
  const lookup = page.getByRole('form', { name: 'Find device', exact: true });
  await lookup.getByLabel('Serial number', { exact: true }).fill(serial);
  await lookup
    .getByRole('button', { name: 'Find device', exact: true })
    .click();
  const submission = page.getByRole('form', {
    name: 'Submit claim',
    exact: true,
  });
  await submission
    .getByLabel('Claim type', { exact: true })
    .selectOption('WARRANTY');
  await submission
    .getByLabel('Description', { exact: true })
    .fill('Fictional journey device does not power on.');
  const submitted = page.waitForResponse(
    (response) =>
      response.url().endsWith('/api/claims') &&
      response.request().method() === 'POST',
  );
  await submission
    .getByRole('button', { name: 'Submit claim', exact: true })
    .click();
  const response = await submitted;
  expect(response.status()).toBe(201);
  const result = (await response.json()) as { id: string };
  await expect(submission.getByRole('status')).toContainText(result.id);
  await openClaim(page, result.id);
  await expect(
    facts(page).getByRole('definition').getByText('Submitted', { exact: true }),
  ).toBeVisible();
  await signOut(page);
  return result.id;
}

export async function assessClaim(page: Page, claimId: string) {
  await signIn(page, 'admin');
  await openClaim(page, claimId);
  await page
    .getByLabel('Warehouse assessor', { exact: true })
    .selectOption(fixtures().staff.warehouse.id);
  const assigned = page.waitForResponse(
    (response) =>
      response.url().endsWith(`/api/claims/${claimId}/assessor`) &&
      response.request().method() === 'PATCH',
  );
  await page
    .getByRole('button', { name: 'Assign assessor', exact: true })
    .click();
  expect((await assigned).status()).toBe(200);
  await expect(
    facts(page)
      .getByRole('definition')
      .getByText('Fictional Journey Warehouse Staff', { exact: true }),
  ).toBeVisible();
  await signOut(page);
  await signIn(page, 'warehouse');
  await openClaim(page, claimId);
  await page
    .getByRole('button', { name: 'Begin assessment', exact: true })
    .click();
  await expect(
    facts(page)
      .getByRole('definition')
      .getByText('Assessment', { exact: true }),
  ).toBeVisible();
  await page
    .getByLabel('Assessment findings', { exact: true })
    .fill('Fictional journey assessment: charging connector is loose.');
  await page
    .getByRole('button', { name: 'Complete assessment', exact: true })
    .click();
  await expect(
    facts(page)
      .getByRole('definition')
      .getByText('Decision pending', { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole('region', { name: 'Assessment', exact: true }),
  ).toContainText('charging connector is loose');
  await signOut(page);
}

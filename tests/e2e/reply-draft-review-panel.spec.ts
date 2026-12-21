import { resolve } from 'node:path';
import type { Page } from '@playwright/test';
import { test, expect } from './helpers/auth-mock.js';
import { fictionalReplyDraft as draft } from './fixtures/reply-draft-data.js';

const listEndpoint = 'http://127.0.0.1:3002/api/claims/*/reply-drafts';
const reviewEndpoint = `${listEndpoint}/*/review`;
const listed = { ...draft, isOutdated: false };
const reviewed = {
  ...draft,
  version: 2,
  reviewStatus: 'REVIEWED',
  reviewedById: draft.generatedById,
  reviewedAt: '2026-12-16T02:00:00.000Z',
};
const panel = (page: Page) =>
  page.getByRole('region', { name: 'Customer reply drafts' });
const confirmation = (page: Page) =>
  panel(page).getByRole('checkbox', {
    name: 'I checked this saved reply against the claim record and fictional policy.',
  });

test.beforeEach(async ({ page }) => {
  const path = resolve(
    'tests/e2e/fixtures/reply-drafts-panel-harness.tsx',
  ).replaceAll('\\', '/');
  await page.route('**/src/main.tsx*', (route) =>
    route.fulfill({
      contentType: 'application/javascript',
      body: `import ${JSON.stringify(`/@fs/${path.replace(/^\/+/, '')}`)};`,
    }),
  );
  await page.route(listEndpoint, (route) => route.fulfill({ json: [listed] }));
  await page.route(reviewEndpoint, (route) => route.fulfill({ status: 500 }));
});

test('requires explicit confirmation, posts the inspected version, and refreshes the review label', async ({
  page,
}) => {
  let recorded = false;
  let calls = 0;
  await page.route(listEndpoint, (route) =>
    route.fulfill({
      json: [recorded ? { ...reviewed, isOutdated: false } : listed],
    }),
  );
  await page.route(reviewEndpoint, (route) => {
    calls++;
    expect(route.request().method()).toBe('POST');
    expect(route.request().headers().authorization).toBe(
      'Bearer fictional-drafts-token',
    );
    expect(route.request().postDataJSON()).toEqual({ expectedVersion: 1 });
    recorded = true;
    return route.fulfill({ json: reviewed });
  });
  await page.goto('/');
  await expect(
    panel(page).getByRole('button', { name: 'Mark as reviewed' }),
  ).toBeDisabled();
  expect(calls).toBe(0);
  await confirmation(page).check();
  await panel(page).getByRole('button', { name: 'Mark as reviewed' }).click();
  await expect(
    panel(page).getByText('Reviewed', { exact: true }),
  ).toBeVisible();
  await expect(
    panel(page).getByText('Pending review', { exact: true }),
  ).toHaveCount(0);
  await expect(
    panel(page).getByText('Reply marked as reviewed. No message was sent.'),
  ).toHaveCount(0);
  await expect(confirmation(page)).toHaveCount(0);
  await expect(
    panel(page).getByRole('button', { name: 'Mark as reviewed' }),
  ).toHaveCount(0);
  expect(calls).toBe(1);
  await expect(page.getByLabel('Form submits')).toHaveText('0');
});

test('prevents duplicate review clicks and competing actions while recording', async ({
  page,
}) => {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  let calls = 0;
  await page.route(reviewEndpoint, async (route) => {
    calls++;
    await gate;
    await route.fulfill({ json: reviewed }).catch(() => {});
  });
  await page.goto('/');
  await confirmation(page).check();
  await panel(page)
    .getByRole('button', { name: 'Mark as reviewed' })
    .evaluate((button) => {
      (button as HTMLButtonElement).click();
      (button as HTMLButtonElement).click();
    });
  await expect(
    panel(page).getByRole('button', { name: 'Recording review…' }),
  ).toBeDisabled();
  await expect(
    panel(page).getByRole('button', { name: 'Refresh drafts', exact: true }),
  ).toBeDisabled();
  await expect(
    panel(page).getByRole('button', { name: 'Generate reply draft' }),
  ).toBeDisabled();
  await expect(
    panel(page).getByRole('button', { name: 'Edit draft' }),
  ).toBeDisabled();
  await expect.poll(() => calls).toBe(1);
  release();
  await expect(
    panel(page).getByRole('button', { name: 'Refresh drafts', exact: true }),
  ).toBeEnabled();
  await expect(
    panel(page).getByText('Reply marked as reviewed. No message was sent.'),
  ).toHaveCount(0);
  expect(calls).toBe(1);
});

for (const [status, message] of [
  [
    400,
    'The review request is invalid. Refresh drafts before reviewing again.',
  ],
  [
    401,
    'Your session could not be verified. Please sign out and sign in again.',
  ],
  [403, 'You do not have permission to review this reply draft.'],
  [
    404,
    'The claim or draft could not be found in your permitted scope. Refresh drafts.',
  ],
  [
    409,
    'The draft changed, was already reviewed, or is outdated. Refresh drafts and review the current content. Outdated drafts must be regenerated.',
  ],
  [
    503,
    'Unable to confirm the review was recorded. Refresh drafts before trying again.',
  ],
] as const) {
  test(`reports review HTTP ${status} and requires refresh and renewed confirmation`, async ({
    page,
  }) => {
    let calls = 0;
    await page.route(reviewEndpoint, (route) => {
      calls++;
      return route.fulfill({ status });
    });
    await page.goto('/');
    await confirmation(page).check();
    await panel(page).getByRole('button', { name: 'Mark as reviewed' }).click();
    await expect(panel(page).getByRole('alert')).toHaveText(message);
    await expect(
      panel(page).getByRole('button', { name: 'Mark as reviewed' }),
    ).toBeDisabled();
    expect(calls).toBe(1);
    await panel(page)
      .getByRole('button', { name: 'Refresh before reviewing again' })
      .click();
    await expect(confirmation(page)).not.toBeChecked();
    await expect(
      panel(page).getByRole('button', { name: 'Mark as reviewed' }),
    ).toBeDisabled();
    expect(calls).toBe(1);
  });
}

test('does not offer review on outdated or already-reviewed drafts', async ({
  page,
}) => {
  await page.route(listEndpoint, (route) =>
    route.fulfill({
      json: [
        { ...listed, isOutdated: true },
        {
          ...reviewed,
          id: '55555555-5555-4555-8555-555555555555',
          isOutdated: false,
        },
      ],
    }),
  );
  await page.goto('/');
  await expect(panel(page).getByRole('article')).toHaveCount(2);
  await expect(confirmation(page)).toHaveCount(0);
  await expect(
    panel(page).getByRole('button', { name: 'Mark as reviewed' }),
  ).toHaveCount(0);
});

test('clears approval after editing and reviews the new saved version only', async ({
  page,
}) => {
  let current = listed;
  const inspectedVersions: number[] = [];
  await page.route(listEndpoint, (route) => route.fulfill({ json: [current] }));
  await page.route(reviewEndpoint, (route) => {
    const { expectedVersion } = route.request().postDataJSON();
    inspectedVersions.push(expectedVersion);
    current = {
      ...current,
      version: current.version + 1,
      reviewStatus: 'REVIEWED',
      reviewedById: draft.generatedById,
      reviewedAt: reviewed.reviewedAt,
    } as typeof current;
    const response = { ...current };
    Reflect.deleteProperty(response, 'isOutdated');
    return route.fulfill({ json: response });
  });
  await page.route(`${listEndpoint}/${draft.id}`, (route) => {
    expect(route.request().method()).toBe('PATCH');
    const input = route.request().postDataJSON();
    expect(input.expectedVersion).toBe(2);
    current = {
      ...current,
      subject: input.subject,
      body: input.body,
      references: input.references,
      version: 3,
      reviewStatus: 'PENDING_REVIEW',
      reviewedById: null,
      reviewedAt: null,
    };
    const response = { ...current };
    Reflect.deleteProperty(response, 'isOutdated');
    return route.fulfill({ json: response });
  });
  await page.goto('/');
  await confirmation(page).check();
  await panel(page).getByRole('button', { name: 'Mark as reviewed' }).click();
  await expect(
    panel(page).getByText('Reviewed', { exact: true }),
  ).toBeVisible();
  await panel(page).getByRole('button', { name: 'Edit draft' }).click();
  const editor = panel(page).getByRole('form', { name: 'Edit reply draft' });
  await editor
    .getByLabel('Subject', { exact: true })
    .fill('Edited after human review');
  await editor.getByRole('button', { name: 'Save changes' }).click();
  await expect(
    panel(page).getByText('Pending review', { exact: true }),
  ).toBeVisible();
  await expect(confirmation(page)).not.toBeChecked();
  await confirmation(page).check();
  await panel(page).getByRole('button', { name: 'Mark as reviewed' }).click();
  await expect(
    panel(page).getByText('Reviewed', { exact: true }),
  ).toBeVisible();
  expect(inspectedVersions).toEqual([1, 3]);
});

test('recovers a lost success response by reading instead of repeating approval', async ({
  page,
}) => {
  let recorded = false;
  let calls = 0;
  await page.route(listEndpoint, (route) =>
    route.fulfill({
      json: [recorded ? { ...reviewed, isOutdated: false } : listed],
    }),
  );
  await page.route(reviewEndpoint, (route) => {
    recorded = true;
    calls++;
    return route.abort('failed');
  });
  await page.goto('/');
  await confirmation(page).check();
  await panel(page).getByRole('button', { name: 'Mark as reviewed' }).click();
  await expect(panel(page).getByRole('alert')).toHaveText(
    'Unable to confirm the review was recorded. Refresh drafts before trying again.',
  );
  await panel(page)
    .getByRole('button', { name: 'Refresh before reviewing again' })
    .click();
  await expect(
    panel(page).getByText('Reviewed', { exact: true }),
  ).toBeVisible();
  expect(calls).toBe(1);
});

for (const action of [
  'Change claim',
  'Change session',
  'Close drafts',
  'Sign out',
]) {
  test(`ignores a late review response after ${action}`, async ({ page }) => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    let calls = 0;
    await page.route(reviewEndpoint, async (route) => {
      calls++;
      await gate;
      await route.fulfill({ json: reviewed }).catch(() => {});
    });
    await page.goto('/');
    await confirmation(page).check();
    await panel(page).getByRole('button', { name: 'Mark as reviewed' }).click();
    await expect.poll(() => calls).toBe(1);
    await page.getByRole('button', { name: action, exact: true }).click();
    release();
    await expect(
      page.getByText('Reply marked as reviewed. No message was sent.'),
    ).toHaveCount(0);
    if (action === 'Change claim' || action === 'Change session')
      await expect(confirmation(page)).not.toBeChecked();
  });
}

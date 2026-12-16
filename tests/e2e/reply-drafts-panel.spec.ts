import { resolve } from 'node:path';
import { test, expect } from './helpers/auth-mock.js';

const endpoint = 'http://127.0.0.1:3002/api/claims/*/reply-drafts';
const draft = {
  id: '33333333-3333-4333-8333-333333333333',
  claimId: '11111111-1111-4111-8111-111111111111',
  generatedById: '44444444-4444-4444-8444-444444444444',
  reviewedById: null,
  subject: 'Fictional newest reply',
  body: 'The assessment is complete.\nA decision is pending.',
  references: [
    { source: 'claim', field: 'status' },
    { source: 'policy', sectionId: 'independent-checks-and-human-decisions' },
  ],
  reviewStatus: 'PENDING_REVIEW',
  claimVersion: 4,
  version: 1,
  mode: 'gemini',
  providerModel: 'fictional-model',
  promptVersion: 'reply-draft-v3',
  policyVersion: 'devicecare-sample-v1',
  reviewedAt: null,
  createdAt: '2026-12-16T02:00:00.000Z',
  updatedAt: '2026-12-16T02:00:00.000Z',
  isOutdated: false,
};

test.beforeEach(async ({ page }) => {
  const path = resolve(
    'tests/e2e/fixtures/reply-drafts-panel-harness.tsx',
  ).replaceAll('\\', '/');
  await page.route('**/src/main.tsx*', (route) =>
    route.fulfill({
      contentType: 'application/javascript',
      body: `import ${JSON.stringify(`/@fs/${path}`)};`,
    }),
  );
  await page.route(endpoint, (route) => route.fulfill({ json: [draft] }));
});

test('renders saved content, review labels and expandable sources in server order', async ({
  page,
}) => {
  const outdated = {
    ...draft,
    id: '55555555-5555-4555-8555-555555555555',
    subject: 'Fictional older reply',
    mode: 'mock',
    providerModel: null,
    reviewStatus: 'REVIEWED',
    reviewedById: draft.generatedById,
    reviewedAt: draft.createdAt,
    isOutdated: true,
  };
  await page.route(endpoint, (route) =>
    route.fulfill({ json: [draft, outdated] }),
  );
  await page.goto('/');
  const panel = page.getByRole('region', { name: 'Customer reply drafts' });
  await expect(panel.getByRole('article')).toHaveCount(2);
  await expect(panel.getByRole('heading', { level: 4 })).toHaveText([
    'Fictional newest reply',
    'Fictional older reply',
  ]);
  const newest = panel.getByRole('article').first();
  await expect(
    newest.getByText('Pending review', { exact: true }),
  ).toBeVisible();
  await expect(newest.getByText(/AI-generated reply draft/)).toBeVisible();
  await expect(
    newest.getByText('The assessment is complete.', { exact: false }),
  ).toBeVisible();
  await newest.getByText('Sources for staff review').click();
  await expect(newest.getByText('Claim status', { exact: true })).toBeVisible();
  await expect(
    newest.getByText(
      'Fictional policy: Independent checks and human decisions',
      { exact: true },
    ),
  ).toBeVisible();
  const older = panel.getByRole('article').last();
  await expect(older.getByText(/Mock reply draft/)).toBeVisible();
  await expect(
    older.getByText('Outdated — regenerate before review'),
  ).toBeVisible();
  await expect(older.getByText('Reviewed', { exact: true })).toHaveCount(0);
});

test('shows empty state and refreshes without submitting its surrounding form', async ({
  page,
}) => {
  let empty = true;
  await page.route(endpoint, (route) =>
    route.fulfill({ json: empty ? [] : [draft] }),
  );
  await page.goto('/');
  const panel = page.getByRole('region', { name: 'Customer reply drafts' });
  await expect(panel.getByRole('status')).toHaveText('No reply drafts saved.');
  empty = false;
  await panel.getByRole('button', { name: 'Refresh drafts' }).click();
  await expect(panel.getByRole('article')).toHaveCount(1);
  await expect(page.getByLabel('Form submits')).toHaveText('0');
});

for (const [status, message] of [
  [400, 'The claim ID is invalid.'],
  [
    401,
    'Your session could not be verified. Please sign out and sign in again.',
  ],
  [403, 'You do not have permission to view reply drafts for this claim.'],
  [404, 'No claim was found in your permitted scope.'],
  [503, 'Unable to load reply drafts. Please try again.'],
] as const) {
  test(`shows HTTP ${status} failure and permits refresh recovery`, async ({
    page,
  }) => {
    let failed = true;
    await page.route(endpoint, (route) =>
      failed ? route.fulfill({ status }) : route.fulfill({ json: [draft] }),
    );
    await page.goto('/');
    const panel = page.getByRole('region', { name: 'Customer reply drafts' });
    await expect(panel.getByRole('alert')).toHaveText(message);
    failed = false;
    await panel.getByRole('button', { name: 'Refresh drafts' }).click();
    await expect(panel.getByRole('article')).toHaveCount(1);
  });
}

test('clears previous content while a new claim loads and ignores an aborted response on close', async ({
  page,
}) => {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(endpoint, async (route) => {
    if (route.request().url().includes('22222222-2222-4222-8222-222222222222'))
      await gate;
    await route.fulfill({ json: [draft] }).catch(() => {});
  });
  await page.goto('/');
  const panel = page.getByRole('region', { name: 'Customer reply drafts' });
  await expect(panel.getByRole('article')).toHaveCount(1);
  await page.getByRole('button', { name: 'Change claim' }).click();
  await expect(panel.getByRole('status')).toHaveText('Loading reply drafts…');
  await expect(panel.getByRole('article')).toHaveCount(0);
  await expect(
    panel.getByRole('button', { name: 'Refresh drafts' }),
  ).toBeDisabled();
  await page.getByRole('button', { name: 'Close drafts' }).click();
  release();
  await expect(panel).toHaveCount(0);
});

test('reloads under a changed session and hides content on sign out', async ({
  page,
}) => {
  const tokens: (string | undefined)[] = [];
  await page.route(endpoint, (route) => {
    tokens.push(route.request().headers().authorization);
    return route.fulfill({ json: [draft] });
  });
  await page.goto('/');
  const panel = page.getByRole('region', { name: 'Customer reply drafts' });
  await expect(panel.getByRole('article')).toHaveCount(1);
  await page.getByRole('button', { name: 'Change session' }).click();
  await expect
    .poll(() => tokens.includes('Bearer fictional-new-token'))
    .toBe(true);
  await expect(panel.getByRole('article')).toHaveCount(1);
  await page.getByRole('button', { name: 'Sign out', exact: true }).click();
  await expect(panel).toHaveCount(0);
});

for (const query of ['signedOut', 'idle']) {
  test(`does not fetch without required context (${query})`, async ({
    page,
  }) => {
    let calls = 0;
    await page.route(endpoint, (route) => {
      calls++;
      return route.fulfill({ json: [draft] });
    });
    await page.goto(`/?${query}`);
    await expect(
      page.getByRole('button', { name: 'Close drafts' }),
    ).toBeVisible();
    await expect(
      page.getByRole('region', { name: 'Customer reply drafts' }),
    ).toHaveCount(0);
    expect(calls).toBe(0);
  });
}

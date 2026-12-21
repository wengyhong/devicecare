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
      body: `import ${JSON.stringify(`/@fs/${path.replace(/^\/+/, '')}`)};`,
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

for (const width of [375, 1280]) {
  test(`compact draft layout and full-text expansion work at ${width}px`, async ({
    page,
  }, testInfo) => {
    const body = 'Fictional recorded assessment details. '.repeat(20).trim();
    await page.setViewportSize({ width, height: 900 });
    await page.route(endpoint, (route) =>
      route.fulfill({ json: [{ ...draft, body }] }),
    );
    await page.goto('/');
    const panel = page.getByRole('region', {
      name: 'Customer reply drafts',
      exact: true,
    });
    const article = panel.getByRole('article');
    await expect(article).toBeVisible();
    const header = (await panel
      .getByRole('heading', { name: 'Customer reply drafts', exact: true })
      .boundingBox())!;
    const refresh = (await panel
      .getByRole('button', { name: 'Refresh drafts', exact: true })
      .boundingBox())!;
    const panelBounds = (await panel.boundingBox())!;
    expect(refresh.x + refresh.width).toBeCloseTo(
      panelBounds.x + panelBounds.width,
      0,
    );
    expect(
      Math.abs(refresh.y + refresh.height / 2 - header.y - header.height / 2),
    ).toBeLessThan(2);
    const generate = (await panel
      .getByRole('button', { name: 'Generate reply draft', exact: true })
      .boundingBox())!;
    expect(generate.width).toBeLessThan(panelBounds.width - 40);
    expect(generate.x + generate.width / 2).toBeCloseTo(
      panelBounds.x + panelBounds.width / 2,
      0,
    );
    const text = article.getByText(body, { exact: true });
    await expect(text).toHaveCSS('-webkit-line-clamp', '3');
    const collapsedHeight = (await text.boundingBox())!.height;
    await panel.screenshot({
      path: testInfo.outputPath(`reply-drafts-${width}.png`),
    });
    await article
      .getByRole('button', { name: 'Read full draft', exact: true })
      .click();
    await expect(
      article.getByRole('button', { name: 'Show less', exact: true }),
    ).toHaveAttribute('aria-expanded', 'true');
    expect((await text.boundingBox())!.height).toBeGreaterThan(collapsedHeight);
    await article
      .getByRole('button', { name: 'Show less', exact: true })
      .click();
    await expect(
      article.getByRole('button', { name: 'Read full draft', exact: true }),
    ).toHaveAttribute('aria-expanded', 'false');
    await article
      .getByRole('button', { name: 'Edit draft', exact: true })
      .click();
    await expect(
      article.getByRole('form', { name: 'Edit reply draft' }),
    ).toBeVisible();
    await expect(article.getByLabel('Reply', { exact: true })).toHaveValue(
      body,
    );
    await expect(
      article.getByRole('button', { name: 'Read full draft', exact: true }),
    ).toHaveCount(0);
    await article
      .getByRole('button', { name: 'Cancel editing', exact: true })
      .click();
    await expect(
      article.getByRole('button', { name: 'Read full draft', exact: true }),
    ).toBeVisible();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
    await expect(page.getByLabel('Form submits')).toHaveText('0');
  });
}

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

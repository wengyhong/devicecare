import { test, expect } from '@playwright/test';
import { journeyApiOrigin } from '../../apps/api/test/journeys/journey-configuration.js';
import {
  assessClaim,
  details,
  facts,
  openClaim,
  signIn,
  signOut,
  submitWarrantyClaim,
} from './helpers.js';

test.afterEach(async ({ page }) => {
  if (await page.getByRole('button', { name: 'Sign out', exact: true }).count())
    await signOut(page);
});

for (const outcome of ['REPAIR', 'REPLACEMENT', 'REJECTION'] as const) {
  test(`real warranty journey: ${outcome}`, async ({ page }) => {
    const claimId =
      await test.step('Store staff register a device and submit a claim', () =>
        submitWarrantyClaim(page));
    await test.step('Admin assigns and Warehouse completes the assessment', () =>
      assessClaim(page, claimId));
    await test.step('Admin records the decision and resolves the claim', async () => {
      const authorization = await signIn(page, 'admin');
      await openClaim(page, claimId);
      await page.getByLabel('Outcome', { exact: true }).selectOption(outcome);
      if (outcome === 'REJECTION')
        await page
          .getByLabel('Rejection reason', { exact: true })
          .fill('Fictional journey policy exclusion recorded by Admin.');
      const decision = page.waitForResponse(
        (response) =>
          response.url().endsWith(`/api/claims/${claimId}/decision`) &&
          response.request().method() === 'POST',
      );
      await page
        .getByRole('button', { name: 'Record decision', exact: true })
        .click();
      expect((await decision).status()).toBe(201);
      if (outcome !== 'REJECTION') {
        await expect(
          facts(page)
            .getByRole('definition')
            .getByText('Action in progress', { exact: true }),
        ).toBeVisible();
        await page
          .getByLabel('Completion details', { exact: true })
          .fill('Fictional journey work completed and verified.');
        await page
          .getByRole('button', { name: 'Complete action', exact: true })
          .click();
      }
      await expect(
        facts(page)
          .getByRole('definition')
          .getByText('Resolved', { exact: true }),
      ).toBeVisible();
      await page.reload();
      await expect(
        facts(page)
          .getByRole('definition')
          .getByText('Resolved', { exact: true }),
      ).toBeVisible();
      const history = details(page).getByRole('region', {
        name: 'Claim history',
        exact: true,
      });
      await expect(
        history.getByRole('heading', { name: 'Claim submitted', exact: true }),
      ).toBeVisible();
      await expect(
        history.getByRole('heading', {
          name: 'Decision recorded',
          exact: true,
        }),
      ).toBeVisible();
      const completion = details(page).getByRole('region', {
        name: 'Action completion',
        exact: true,
      });
      if (outcome === 'REJECTION') {
        await expect(completion).toHaveCount(0);
        await expect(
          details(page).getByRole('region', { name: 'Decision', exact: true }),
        ).toContainText('Fictional journey policy exclusion');
      } else
        await expect(completion).toContainText(
          'Fictional journey work completed and verified.',
        );
      const eventsResponse = await page.request.get(
        `${journeyApiOrigin}/api/automation/events?status=PENDING&pageSize=100`,
        { headers: { Authorization: authorization } },
      );
      expect(eventsResponse.status()).toBe(200);
      const events = (await eventsResponse.json()) as {
        items: { claimId: string; eventType: string; attemptCount: number }[];
      };
      const queued = events.items.filter((event) => event.claimId === claimId);
      expect(queued.map((event) => event.eventType).sort()).toEqual([
        'claim.submitted',
        'decision.recorded',
      ]);
      expect(queued.every((event) => event.attemptCount === 0)).toBe(true);
      await signOut(page);
    });

    if (outcome === 'REPAIR') {
      await test.step('Support explicitly saves and reviews a mock reply', async () => {
        await signIn(page, 'support');
        await openClaim(page, claimId);
        const drafts = page.getByRole('region', {
          name: 'Customer reply drafts',
          exact: true,
        });
        await drafts
          .getByRole('button', { name: 'Generate reply draft', exact: true })
          .click();
        const preview = drafts.getByRole('article', {
          name: 'Unsaved reply draft',
          exact: true,
        });
        await expect(
          preview.getByText('Mock reply draft', { exact: true }),
        ).toBeVisible();
        await preview
          .getByRole('button', { name: 'Save draft', exact: true })
          .click();
        await expect(preview).toHaveCount(0);
        const saved = drafts.getByRole('article');
        await expect(saved).toHaveCount(1);
        await saved.getByRole('checkbox').check();
        await saved
          .getByRole('button', { name: 'Mark as reviewed', exact: true })
          .click();
        await expect(
          saved.getByText('Reviewed', { exact: true }),
        ).toBeVisible();
        await page.reload();
        await expect(
          drafts.getByRole('article').getByText('Reviewed', { exact: true }),
        ).toBeVisible();
      });
    }
  });
}

test('a second store is denied the first store claim through both UI and real API', async ({
  page,
}) => {
  const claimId = await submitWarrantyClaim(page);
  const authorization = await signIn(page, 'store2');
  const denied = page.waitForResponse((response) =>
    response.url().endsWith(`/api/claims/${claimId}`),
  );
  await page.goto(`/claims/${claimId}`);
  expect((await denied).status()).toBe(404);
  await expect(details(page).getByRole('alert')).toHaveText(
    'No claim was found in your permitted scope.',
  );
  await expect(facts(page)).toHaveCount(0);
  for (const suffix of ['', '/history', '/attachments']) {
    const response = await page.request.get(
      `${journeyApiOrigin}/api/claims/${claimId}${suffix}`,
      { headers: { Authorization: authorization } },
    );
    expect(response.status()).toBe(404);
  }
  const unauthenticated = await page.request.get(
    `${journeyApiOrigin}/api/claims/${claimId}`,
  );
  expect(unauthenticated.status()).toBe(401);
});

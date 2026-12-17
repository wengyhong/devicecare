import {
  test,
  expect,
  signIn,
  fictionalClaimList,
  fictionalClaimDetails,
} from './helpers/auth-mock';
import type { Page } from '@playwright/test';

const recent = (page: Page) =>
  page.getByRole('region', { name: 'Recent claims', exact: true });
const dashboard = (page: Page) =>
  page.getByRole('region', { name: 'Operational dashboard' });

test('Store staff keep an empty actionable queue separate from the five newest claims', async ({
  page,
  services,
}) => {
  const items = Array.from({ length: 5 }, (_, index) => ({
    ...fictionalClaimList.items[0],
    id:
      index === 0
        ? fictionalClaimDetails.id
        : `90000000-0000-4000-8000-${String(index).padStart(12, '0')}`,
    serialNumber: `RECENT-${index + 1}`,
    status: index === 1 ? 'RESOLVED' : 'SUBMITTED',
    createdAt: `2026-12-${String(16 - index).padStart(2, '0')}T12:00:00.000Z`,
  }));
  services.getClaims = (route) =>
    route.fulfill({
      json: {
        ...fictionalClaimList,
        pageSize: Number(
          new URL(route.request().url()).searchParams.get('pageSize'),
        ),
        total: 7,
        items,
      },
    });
  await signIn(page);
  await expect(recent(page).getByRole('table')).toBeVisible();
  const queue = page.getByRole('region', {
    name: 'Your work queue',
    exact: true,
  });
  await expect(queue).toBeVisible();
  await expect(queue).toContainText('No claims need your attention.');
  await expect(queue.getByRole('table')).toHaveCount(0);
  await expect(queue.getByRole('button', { name: /View claim/ })).toHaveCount(
    0,
  );
  await expect(
    recent(page).getByRole('columnheader', { name: 'Next action' }),
  ).toHaveCount(0);
  await expect(
    recent(page).getByRole('cell', { name: 'Resolved', exact: true }),
  ).toBeVisible();
  await expect(recent(page).getByRole('row')).toHaveCount(6);
  for (let index = 0; index < 5; index++)
    await expect(
      recent(page)
        .getByRole('row')
        .nth(index + 1),
    ).toContainText(`RECENT-${index + 1}`);
  for (const call of services.claimListCalls) {
    const url = new URL(call.url);
    expect(url.searchParams.get('page')).toBe('1');
    expect(url.searchParams.get('pageSize')).toBe('5');
    expect(url.searchParams.has('status')).toBe(false);
    expect(call.authorization).toBe(`Bearer ${services.session.access_token}`);
  }
  await recent(page).getByRole('link', { name: 'View all claims' }).click();
  await expect(page).toHaveURL('/claims');
  await expect(
    page
      .getByRole('region', { name: 'Claims', exact: true })
      .getByRole('table'),
  ).toBeVisible();
  expect(
    new URL(services.claimListCalls.at(-1)!.url).searchParams.get('pageSize'),
  ).toBe('20');
});

test('a recent claim opens the shared details screen without performing a workflow action', async ({
  page,
  services,
}) => {
  await signIn(page);
  const button = recent(page).getByRole('button', {
    name: fictionalClaimDetails.id,
    exact: true,
  });
  await button.focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(`/claims/${fictionalClaimDetails.id}`);
  await expect(
    page.getByRole('region', { name: 'Claim details', exact: true }),
  ).toContainText(fictionalClaimDetails.description);
  expect(services.assignmentCalls).toHaveLength(0);
  expect(services.assessmentStartCalls).toHaveLength(0);
  expect(services.decisionCalls).toHaveLength(0);
});

test('an empty assigned-store history has a tracking-specific empty state', async ({
  page,
  services,
}) => {
  services.getClaims = (route) =>
    route.fulfill({
      json: { ...fictionalClaimList, pageSize: 5, items: [], total: 0 },
    });
  await signIn(page);
  await expect(recent(page)).toContainText(
    'No claims found for your assigned stores.',
  );
  await expect(recent(page).getByRole('table')).toHaveCount(0);
  await expect(
    recent(page).getByRole('link', { name: 'View all claims' }),
  ).toBeVisible();
});

for (const [status, message] of [
  [
    401,
    'Your session could not be verified. Please sign out and sign in again.',
  ],
  [403, 'You do not have permission to view claims.'],
  [500, 'Unable to load recent claims. Open Claims to try again.'],
] as const) {
  test(`recent claims handle ${status} without hiding the dashboard`, async ({
    page,
    services,
  }) => {
    services.getClaims = (route) => route.fulfill({ status });
    await signIn(page);
    await expect(recent(page).getByRole('alert')).toHaveText(message);
    await expect(
      dashboard(page).getByRole('heading', { name: 'Operational dashboard' }),
    ).toBeVisible();
    await expect(
      dashboard(page).getByRole('button', { name: 'Refresh dashboard' }),
    ).toBeEnabled();
    await expect(recent(page).getByRole('table')).toHaveCount(0);
  });
}

test('Refresh dashboard retries recent claims after a failure', async ({
  page,
  services,
}) => {
  services.getClaims = (route) => route.fulfill({ status: 503 });
  await signIn(page);
  await expect(recent(page).getByRole('alert')).toBeVisible();
  const reads = services.claimListCalls.length;
  services.getClaims = (route) =>
    route.fulfill({ json: { ...fictionalClaimList, pageSize: 5 } });
  await dashboard(page)
    .getByRole('button', { name: 'Refresh dashboard' })
    .click();
  await expect(recent(page).getByRole('table')).toBeVisible();
  await expect(recent(page).getByRole('alert')).toHaveCount(0);
  expect(services.claimListCalls.length).toBeGreaterThan(reads);
});

test('a delayed recent-claims response cannot restore content after sign-out', async ({
  page,
  services,
}) => {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  let completed = 0;
  services.getClaims = async (route) => {
    await gate;
    try {
      await route.fulfill({ json: { ...fictionalClaimList, pageSize: 5 } });
    } finally {
      completed++;
    }
  };
  try {
    await signIn(page);
    await expect(recent(page).getByRole('status')).toHaveText(
      'Loading recent claims…',
    );
    await page.getByRole('button', { name: 'Sign out', exact: true }).click();
    await expect(page.getByLabel('Email', { exact: true })).toBeVisible();
  } finally {
    release();
  }
  await expect.poll(() => completed).toBe(services.claimListCalls.length);
  await expect(recent(page)).toHaveCount(0);
});

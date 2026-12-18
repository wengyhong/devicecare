import type { Page } from '@playwright/test';
import {
  test,
  expect,
  signIn,
  fictionalStaff,
  fictionalClaimDetails,
  fictionalClaimList,
} from './helpers/auth-mock.js';

const claim = fictionalClaimDetails;
const item = {
  id: claim.id,
  type: claim.type,
  status: claim.status,
  createdAt: claim.createdAt,
  serialNumber: claim.purchase.device.serialNumber,
  storeCode: claim.purchase.store.code,
  storeName: claim.purchase.store.name,
};
const summary = {
  generatedAt: '2026-12-09T12:00:00.000Z',
  assessmentSlaHours: 48,
  openClaims: 12,
  claimsByStatus: {
    SUBMITTED: 9,
    ASSESSMENT: 1,
    DECISION_PENDING: 1,
    ACTION_IN_PROGRESS: 1,
    RESOLVED: 2,
  },
  claimsByStore: [
    {
      storeId: fictionalStaff.storeIds[0],
      code: item.storeCode,
      name: item.storeName,
      count: 14,
    },
  ],
  overdueAssessments: 3,
  averageResolutionHours: 3.5,
  workQueue: { total: 12, items: [item] },
};

function panel(page: Page) {
  return page.getByRole('region', {
    name: 'Operational dashboard',
    exact: true,
  });
}
function activity(page: Page, role = 'STORE_STAFF') {
  return panel(page).getByRole('region', {
    name: role === 'STORE_STAFF' ? 'Recent claims' : 'Your work queue',
    exact: true,
  });
}

test.beforeEach(async ({ services }) => {
  services.getDashboard = (route) =>
    route.fulfill({ json: { ...summary, workQueue: { total: 0, items: [] } } });
});

test('does not mount or request the dashboard while signed out', async ({
  page,
  services,
}) => {
  await page.goto('/');
  await expect(page.getByLabel('Email', { exact: true })).toBeVisible();
  await expect(panel(page)).toHaveCount(0);
  expect(services.dashboardCalls).toEqual([]);
});

for (const role of [
  'STORE_STAFF',
  'SUPPORT_STAFF',
  'WAREHOUSE_STAFF',
  'ADMIN',
]) {
  test(`shows server-returned metrics for ${role} with the session token`, async ({
    page,
    services,
  }) => {
    services.staff = (route) =>
      route.fulfill({ json: { ...fictionalStaff, role } });
    services.getDashboard = (route) =>
      route.fulfill({
        json: {
          ...summary,
          workQueue:
            role === 'STORE_STAFF'
              ? { total: 0, items: [] }
              : summary.workQueue,
        },
      });
    await signIn(page);
    await expect(panel(page).locator('dl').first().locator('dd')).toHaveText([
      '12',
      '3',
      '3.5 hours',
    ]);
    await expect(
      panel(page)
        .getByRole('region', { name: 'Claims by status' })
        .locator('dd'),
    ).toHaveText(['9', '1', '1', '1', '2']);
    const stores = panel(page).getByRole('region', { name: 'Claims by store' });
    await expect(stores.getByRole('columnheader')).toHaveText([
      'Store code',
      'Store name',
      'Claims',
    ]);
    await expect(stores.getByRole('cell')).toHaveText([item.storeName, '14']);
    await expect(
      panel(page)
        .getByRole('region', { name: 'Claims by status' })
        .getByRole('link'),
    ).toHaveCount(5);
    if (role === 'STORE_STAFF') {
      await expect(
        page.getByRole('region', { name: 'Your work queue', exact: true }),
      ).toContainText('No claims need your attention.');
      await expect(activity(page, role).getByRole('table')).toBeVisible();
    } else {
      await expect(activity(page, role).getByRole('table')).toBeVisible();
    }
    await expect(panel(page).locator('time').first()).toHaveAttribute(
      'datetime',
      summary.generatedAt,
    );
    expect(services.dashboardCalls.length).toBeGreaterThan(0);
    expect(
      services.dashboardCalls.every(
        (call) =>
          call.authorization === `Bearer ${services.session.access_token}`,
      ),
    ).toBe(true);
  });
}

test('shows all empty states while preserving zero resolution hours', async ({
  page,
  services,
}) => {
  services.getDashboard = (route) =>
    route.fulfill({
      json: {
        ...summary,
        openClaims: 0,
        overdueAssessments: 0,
        averageResolutionHours: 0,
        claimsByStatus: {
          SUBMITTED: 0,
          ASSESSMENT: 0,
          DECISION_PENDING: 0,
          ACTION_IN_PROGRESS: 0,
          RESOLVED: 0,
        },
        claimsByStore: [],
        workQueue: { total: 0, items: [] },
      },
    });
  services.getClaims = (route) =>
    route.fulfill({
      json: { ...fictionalClaimList, pageSize: 5, total: 0, items: [] },
    });
  await signIn(page);
  await expect(panel(page)).toContainText('0.0 hours');
  await expect(panel(page)).toContainText(
    'No claims available for your assigned access.',
  );
  await expect(activity(page)).toContainText(
    'No claims found for your assigned stores.',
  );
  await expect(panel(page).getByRole('table')).toHaveCount(0);
});

for (const [index, status] of [
  'SUBMITTED',
  'ASSESSMENT',
  'DECISION_PENDING',
  'ACTION_IN_PROGRESS',
  'RESOLVED',
].entries()) {
  test(`the ${status} status card opens the matching Claims filter`, async ({
    page,
    services,
  }) => {
    services.getClaims = (route) => {
      const url = new URL(route.request().url());
      return route.fulfill({
        json: {
          ...fictionalClaimList,
          pageSize: Number(url.searchParams.get('pageSize')),
          items: [
            {
              ...fictionalClaimList.items[0],
              status: url.searchParams.get('status') ?? 'SUBMITTED',
            },
          ],
        },
      });
    };
    await signIn(page);
    const card = panel(page)
      .getByRole('region', { name: 'Claims by status' })
      .locator('dl > div')
      .nth(index);
    const bounds = (await card.boundingBox())!;
    // Check the entire card hit area, including space outside its text.
    await card.click({
      position: { x: bounds.width - 8, y: bounds.height - 8 },
    });
    await expect(page).toHaveURL(`/claims?status=${status}`);
    const claims = page.getByRole('region', { name: 'Claims', exact: true });
    await expect(claims.getByLabel('Claim status')).toHaveValue(status);
    await expect(claims.getByRole('table')).toBeVisible();
    const request = services.claimListCalls.at(-1)!;
    const url = new URL(request.url);
    expect(url.searchParams.get('status')).toBe(status);
    expect(url.searchParams.get('page')).toBe('1');
    expect(request.authorization).toBe(
      `Bearer ${services.session.access_token}`,
    );
    await page.goBack();
    await expect(page).toHaveURL('/');
    await expect(panel(page)).toBeVisible();
  });
}

test('a status card starts at page one after previously browsing a different filtered page', async ({
  page,
  services,
}) => {
  services.getClaims = (route) => {
    const url = new URL(route.request().url());
    return route.fulfill({
      json: {
        ...fictionalClaimList,
        page: Number(url.searchParams.get('page')),
        pageSize: Number(url.searchParams.get('pageSize')),
        total: 61,
      },
    });
  };
  await signIn(page, '/claims?status=RESOLVED&page=3');
  await expect(
    page
      .getByRole('region', { name: 'Claims', exact: true })
      .getByRole('table'),
  ).toBeVisible();
  await page.getByRole('link', { name: 'Overview', exact: true }).click();
  await panel(page)
    .getByRole('link', { name: 'Submitted claims: 9', exact: true })
    .click();
  await expect(page).toHaveURL('/claims?status=SUBMITTED');
  await expect(
    page
      .getByRole('region', { name: 'Claims', exact: true })
      .getByRole('status'),
  ).toContainText('Page 1');
  expect(
    new URL(services.claimListCalls.at(-1)!.url).searchParams.get('page'),
  ).toBe('1');
});

test('a zero-count status remains a keyboard-accessible link to the empty filtered list', async ({
  page,
  services,
}) => {
  services.getDashboard = (route) =>
    route.fulfill({
      json: {
        ...summary,
        claimsByStatus: { ...summary.claimsByStatus, ASSESSMENT: 0 },
        workQueue: { total: 0, items: [] },
      },
    });
  services.getClaims = (route) =>
    route.fulfill({
      json: {
        ...fictionalClaimList,
        pageSize: Number(
          new URL(route.request().url()).searchParams.get('pageSize'),
        ),
        items: [],
        total: 0,
      },
    });
  await signIn(page);
  await panel(page)
    .getByRole('link', { name: 'Assessment claims: 0', exact: true })
    .focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL('/claims?status=ASSESSMENT');
  const claims = page.getByRole('region', { name: 'Claims', exact: true });
  await expect(claims.getByLabel('Claim status')).toHaveValue('ASSESSMENT');
  await expect(claims).toContainText('No claims found.');
});

for (const [status, message] of [
  [
    401,
    'Your session could not be verified. Please sign out and sign in again.',
  ],
  [403, 'You do not have permission to view the dashboard.'],
  [503, 'Unable to load dashboard. Please try again.'],
] as const) {
  test(`shows the ${status} error without displaying stale metrics`, async ({
    page,
    services,
  }) => {
    services.getDashboard = (route) => route.fulfill({ status });
    await signIn(page);
    await expect(panel(page).getByRole('alert')).toHaveText(message);
    await expect(panel(page).locator('dl')).toHaveCount(0);
  });
}

test('refreshes after failure with a disabled button and loading announcement', async ({
  page,
  services,
}) => {
  services.getDashboard = (route) => route.fulfill({ status: 503 });
  await signIn(page);
  await expect(panel(page).getByRole('alert')).toBeVisible();
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  services.getDashboard = async (route) => {
    await gate;
    await route.fulfill({ json: summary });
  };
  await panel(page).getByRole('button', { name: 'Refresh dashboard' }).click();
  await expect(panel(page).getByRole('status')).toHaveText(
    'Loading dashboard…',
  );
  await expect(
    panel(page).getByRole('button', { name: 'Refresh dashboard' }),
  ).toBeDisabled();
  release();
  await expect(activity(page).getByRole('table')).toBeVisible();
  await expect(
    panel(page).getByRole('button', { name: 'Refresh dashboard' }),
  ).toBeEnabled();
});

for (const { role, status, action } of [
  { role: 'ADMIN', status: 'SUBMITTED', action: 'Assign assessor' },
  { role: 'ADMIN', status: 'DECISION_PENDING', action: 'Record decision' },
  { role: 'WAREHOUSE_STAFF', status: 'SUBMITTED', action: 'Start assessment' },
  { role: 'WAREHOUSE_STAFF', status: 'ASSESSMENT', action: 'Record findings' },
  {
    role: 'WAREHOUSE_STAFF',
    status: 'ACTION_IN_PROGRESS',
    action: 'Record completion',
  },
  { role: 'STORE_STAFF', status: 'SUBMITTED', action: 'View claim' },
  { role: 'SUPPORT_STAFF', status: 'SUBMITTED', action: 'View claim' },
]) {
  const source =
    role === 'STORE_STAFF' ? 'Recent claims' : `${action} queue entry`;
  test(`opens existing details from ${role} ${source}`, async ({
    page,
    services,
  }) => {
    services.staff = (route) =>
      route.fulfill({ json: { ...fictionalStaff, role } });
    services.getDashboard = (route) =>
      route.fulfill({
        json: {
          ...summary,
          workQueue:
            role === 'STORE_STAFF'
              ? { total: 0, items: [] }
              : { total: 1, items: [{ ...item, status }] },
        },
      });
    await signIn(page);
    const button = activity(page, role).getByRole('button', {
      name:
        role === 'STORE_STAFF' ? claim.id : `${action}: ${item.serialNumber}`,
      exact: true,
    });
    await button.focus();
    await page.keyboard.press('Enter');
    const details = page.getByRole('region', {
      name: 'Claim details',
      exact: true,
    });
    await expect(details).toHaveCount(1);
    await expect(
      details
        .getByRole('group', { name: 'Claim facts', exact: true })
        .getByText(claim.description, { exact: true }),
    ).toBeVisible();
    expect(services.claimDetailCalls.at(-1)?.url).toContain(
      `/api/claims/${claim.id}`,
    );
    expect(services.assignmentCalls).toEqual([]);
    expect(services.assessmentStartCalls).toEqual([]);
    expect(services.decisionCalls).toEqual([]);
    await details
      .getByRole('button', { name: 'Back from claim details' })
      .click();
    await expect(details).toHaveCount(0);
  });
}

test('uses a single details destination for Recent claims and the full claim list', async ({
  page,
}) => {
  await signIn(page);
  await activity(page).getByRole('button', { name: claim.id }).click();
  const details = page.getByRole('region', {
    name: 'Claim details',
    exact: true,
  });
  await expect(details).toHaveCount(1);
  await page.getByRole('link', { name: 'Claims', exact: true }).click();
  await page
    .getByRole('region', { name: 'Claims', exact: true })
    .getByRole('button', { name: claim.id, exact: true })
    .click();
  await expect(details).toHaveCount(1);
});

test('hides the dashboard and details after sign-out', async ({ page }) => {
  await signIn(page);
  await activity(page).getByRole('button', { name: claim.id }).click();
  await expect(
    page.getByRole('region', { name: 'Claim details', exact: true }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Sign out', exact: true }).click();
  await expect(page.getByLabel('Email', { exact: true })).toBeVisible();
  await expect(panel(page)).toHaveCount(0);
  await expect(
    page.getByRole('region', { name: 'Claim details', exact: true }),
  ).toHaveCount(0);
});

test('refreshes dashboard and claim list after assessor assignment', async ({
  page,
  services,
}) => {
  services.staff = (route) =>
    route.fulfill({ json: { ...fictionalStaff, role: 'ADMIN' } });
  services.assignAssessor = (route) =>
    route.fulfill({
      json: {
        id: claim.id,
        status: 'SUBMITTED',
        version: 2,
        assignedAssessorId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      },
    });
  services.getDashboard = (route) => route.fulfill({ json: summary });
  await signIn(page);
  await activity(page, 'ADMIN')
    .getByRole('button', { name: `Assign assessor: ${item.serialNumber}` })
    .click();
  const form = page.getByRole('form', { name: 'Assign warehouse assessor' });
  await expect(form.getByRole('combobox')).toBeEnabled();
  const dashboardBefore = services.dashboardCalls.length;
  const listBefore = services.claimListCalls.length;
  await form
    .getByRole('combobox')
    .selectOption('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');
  await form
    .getByRole('button', { name: 'Assign assessor', exact: true })
    .click();
  await page.getByRole('link', { name: 'Overview', exact: true }).click();
  await expect
    .poll(() => services.dashboardCalls.length)
    .toBeGreaterThan(dashboardBefore);
  await page.getByRole('link', { name: 'Claims', exact: true }).click();
  await expect
    .poll(() => services.claimListCalls.length)
    .toBeGreaterThan(listBefore);
});

for (const width of [375, 1280]) {
  test(`keeps dashboard controls usable at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await signIn(page);
    await expect(
      activity(page).getByRole('button', {
        name: claim.id,
      }),
    ).toBeVisible();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
  });
}

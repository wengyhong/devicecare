import type { Page } from '@playwright/test';
import {
  test,
  expect,
  signIn,
  fictionalStaff,
  fictionalClaimDetails,
  fictionalClaimList,
  fictionalClaimHistory,
} from './helpers/auth-mock.js';
import type { MockServices } from './helpers/auth-mock.js';

const claim = {
  ...fictionalClaimDetails,
  status: 'DECISION_PENDING',
  version: 5,
  assessment: {
    id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    assessorId: fictionalStaff.staffId,
    findings: 'Fictional device assessment.',
    createdAt: '2026-12-04T04:00:00.000Z',
    assessor: {
      id: fictionalStaff.staffId,
      displayName: 'Fictional Warehouse Staff',
    },
  },
};
const reason = 'Fictional policy excludes accidental damage.';
const decisionId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const decisionTime = '2026-12-04T05:00:00.123Z';
type Outcome = 'REPAIR' | 'REPLACEMENT' | 'REJECTION';
function details(page: Page) {
  return page.getByRole('region', { name: 'Claim details', exact: true });
}
function form(page: Page) {
  return details(page)
    .getByRole('region', { name: 'Next action', exact: true })
    .getByRole('form', { name: 'Record claim decision' });
}
function submit(page: Page) {
  return form(page).getByRole('button', {
    name: 'Record decision',
    exact: true,
  });
}
async function open(page: Page) {
  await signIn(page, '/claims');
  await page
    .getByRole('region', { name: 'Claims', exact: true })
    .getByRole('button', { name: claim.id, exact: true })
    .click();
}
test.beforeEach(async ({ services }) => {
  services.staff = (route) =>
    route.fulfill({ json: { ...fictionalStaff, role: 'ADMIN' } });
  services.getClaimDetails = (route) => route.fulfill({ json: claim });
});

function successfulDecision(services: MockServices, outcome: Outcome) {
  let recorded = false;
  const target = outcome === 'REJECTION' ? 'RESOLVED' : 'ACTION_IN_PROGRESS';
  const resolvedAt = outcome === 'REJECTION' ? decisionTime : null;
  const decision = {
    id: decisionId,
    decidedById: fictionalStaff.staffId,
    outcome,
    rejectionReason: outcome === 'REJECTION' ? reason : null,
    createdAt: decisionTime,
  };
  services.getClaimDetails = (route) =>
    route.fulfill({
      json: {
        ...claim,
        status: recorded ? target : 'DECISION_PENDING',
        version: recorded ? 6 : 5,
        resolvedAt: recorded ? resolvedAt : null,
        decision: recorded
          ? {
              ...decision,
              decidedBy: {
                id: fictionalStaff.staffId,
                displayName: 'Fictional Admin',
              },
            }
          : null,
      },
    });
  services.getClaims = (route) => {
    if (
      recorded &&
      new URL(route.request().url()).searchParams.get('status') ===
        'DECISION_PENDING'
    )
      return route.fulfill({
        json: { ...fictionalClaimList, items: [], total: 0 },
      });
    return route.fulfill({
      json: {
        ...fictionalClaimList,
        items: [
          {
            ...fictionalClaimList.items[0],
            status: recorded ? target : 'DECISION_PENDING',
          },
        ],
      },
    });
  };
  services.getClaimHistory = (route) =>
    route.fulfill({
      json: recorded
        ? [
            {
              ...fictionalClaimHistory[0],
              id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
              claimVersion: 6,
              action: 'DECISION_RECORDED',
              fromStatus: 'DECISION_PENDING',
              toStatus: target,
              actor: {
                id: fictionalStaff.staffId,
                displayName: 'Fictional Admin',
              },
              changes: {
                decisionId,
                outcome,
                rejectionReason: decision.rejectionReason,
                resolvedAt,
              },
            },
            ...fictionalClaimHistory,
          ]
        : fictionalClaimHistory,
    });
  services.recordDecision = (route) => {
    recorded = true;
    return route.fulfill({
      status: 201,
      json: { id: claim.id, status: target, version: 6, resolvedAt, decision },
    });
  };
}

for (const width of [375, 1280]) {
  test(`record decision belongs to the next-action panel and fits ${width}px`, async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width, height: 900 });
    await open(page);
    const nextAction = details(page).getByRole('region', {
      name: 'Next action',
      exact: true,
    });
    const decision = details(page).getByRole('region', {
      name: 'Decision',
      exact: true,
    });
    await expect(
      nextAction.getByRole('form', { name: 'Record claim decision' }),
    ).toBeVisible();
    await expect(decision.getByRole('form')).toHaveCount(0);
    await form(page)
      .getByLabel('Outcome', { exact: true })
      .selectOption('REJECTION');
    const title = (await nextAction
      .getByRole('heading', { name: 'Next action', exact: true })
      .boundingBox())!;
    const action = (await form(page).boundingBox())!;
    const section = (await nextAction.boundingBox())!;
    expect(action.width).toBeLessThanOrEqual(768);
    if (width === 1280) expect(action.width).toBeGreaterThan(640);
    expect(action.x + action.width / 2).toBeCloseTo(
      section.x + section.width / 2,
      0,
    );
    expect(action.y).toBeGreaterThan(title.y + title.height + 16);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
    await nextAction.screenshot({
      path: testInfo.outputPath(`next-action-${width}.png`),
    });
  });
}

for (const outcome of ['REPAIR', 'REPLACEMENT', 'REJECTION'] as const) {
  test(`records ${outcome} and reloads status, latest history and the claim list`, async ({
    page,
    services,
  }) => {
    successfulDecision(services, outcome);
    await open(page);
    await form(page)
      .getByLabel('Outcome', { exact: true })
      .selectOption(outcome);
    if (outcome === 'REJECTION')
      await form(page)
        .getByLabel('Rejection reason', { exact: true })
        .fill(`  ${reason}  `);
    const before = {
      details: services.claimDetailCalls.length,
      history: services.claimHistoryCalls.length,
      list: services.claimListCalls.length,
    };
    await submit(page).click();
    await expect(
      page
        .getByRole('region', { name: 'Decision', exact: true })
        .getByRole('definition')
        .first(),
    ).toHaveText(outcome[0] + outcome.slice(1).toLowerCase());
    const label = outcome === 'REJECTION' ? 'Resolved' : 'Action in progress';
    await expect(
      details(page)
        .locator('dt')
        .filter({ hasText: /^Status$/ })
        .locator('..')
        .getByRole('definition')
        .filter({ hasText: new RegExp(`^${label}$`) }),
    ).toBeVisible();
    await expect(form(page)).toHaveCount(0);
    await expect(
      details(page).getByRole('heading', {
        name: 'Decision recorded',
        exact: true,
      }),
    ).toBeVisible();
    await page.getByRole('link', { name: 'Claims', exact: true }).click();
    await expect(
      page
        .getByRole('region', { name: 'Claims', exact: true })
        .getByRole('cell', { name: label, exact: true }),
    ).toBeVisible();
    await page.goBack();
    await expect(
      details(page).getByRole('region', { name: 'Decision', exact: true }),
    ).toBeVisible();
    expect(services.decisionCalls).toEqual([
      {
        url: `http://127.0.0.1:3002/api/claims/${claim.id}/decision`,
        method: 'POST',
        authorization: `Bearer ${services.session.access_token}`,
        contentType: 'application/json',
        body:
          outcome === 'REJECTION'
            ? { expectedVersion: 5, outcome, rejectionReason: reason }
            : { expectedVersion: 5, outcome },
      },
    ]);
    expect(services.claimDetailCalls.length).toBeGreaterThan(before.details);
    expect(services.claimHistoryCalls.length).toBeGreaterThan(before.history);
    expect(services.claimListCalls.length).toBeGreaterThan(before.list);
    if (outcome === 'REJECTION') {
      await expect(
        details(page)
          .locator('dt')
          .filter({ hasText: /^Resolved$/ })
          .locator('..')
          .locator('time'),
      ).toHaveAttribute('datetime', decisionTime);
    } else
      await expect(
        details(page).getByText('Not resolved', { exact: true }),
      ).toBeVisible();
  });
}

test('removes the decided claim from a Decision Pending filter after returning to the filtered list', async ({
  page,
  services,
}) => {
  successfulDecision(services, 'REJECTION');
  await signIn(page, '/claims');
  await page
    .getByLabel('Claim status', { exact: true })
    .selectOption('DECISION_PENDING');
  await page
    .getByRole('region', { name: 'Claims', exact: true })
    .getByRole('button', { name: claim.id, exact: true })
    .click();
  await form(page)
    .getByLabel('Outcome', { exact: true })
    .selectOption('REJECTION');
  await form(page).getByLabel('Rejection reason', { exact: true }).fill(reason);
  await submit(page).click();
  await expect(
    details(page)
      .locator('dt')
      .filter({ hasText: /^Status$/ })
      .locator('..'),
  ).toBeVisible();
  await details(page)
    .getByRole('button', { name: 'Back from claim details' })
    .click();
  await expect(
    page.getByText('No claims found.', { exact: true }),
  ).toBeVisible();
  await page.goBack();
  await expect(
    details(page)
      .locator('dt')
      .filter({ hasText: /^Status$/ })
      .locator('..')
      .getByRole('definition')
      .filter({ hasText: /^Resolved$/ }),
  ).toBeVisible();
});

for (const role of ['STORE_STAFF', 'WAREHOUSE_STAFF', 'SUPPORT_STAFF']) {
  test(`does not mount decision controls for ${role}`, async ({
    page,
    services,
  }) => {
    services.staff = (route) =>
      route.fulfill({ json: { ...fictionalStaff, role } });
    await open(page);
    await expect(
      details(page)
        .locator('dt')
        .filter({ hasText: /^Status$/ })
        .locator('..'),
    ).toBeVisible();
    await expect(form(page)).toHaveCount(0);
    expect(services.decisionCalls).toEqual([]);
  });
}
for (const status of [
  'SUBMITTED',
  'ASSESSMENT',
  'ACTION_IN_PROGRESS',
  'RESOLVED',
]) {
  test(`does not mount decision controls for ${status}`, async ({
    page,
    services,
  }) => {
    services.getClaimDetails = (route) =>
      route.fulfill({ json: { ...claim, status } });
    await open(page);
    await expect(
      details(page)
        .locator('dt')
        .filter({ hasText: /^Status$/ })
        .locator('..'),
    ).toBeVisible();
    await expect(form(page)).toHaveCount(0);
    expect(services.decisionCalls).toEqual([]);
  });
}

test('sends the refreshed version after a conflict and an explicit reload', async ({
  page,
  services,
}) => {
  services.recordDecision = (route) => route.fulfill({ status: 409 });
  await open(page);
  await submit(page).click();
  await expect(form(page).getByRole('alert')).toContainText(
    'Refresh the claim',
  );
  await expect(submit(page)).toBeDisabled();
  services.getClaimDetails = (route) =>
    route.fulfill({ json: { ...claim, version: 6 } });
  await details(page).getByRole('button', { name: 'Refresh details' }).click();
  await expect(submit(page)).toBeEnabled();
  await submit(page).click();
  await expect(submit(page)).toBeDisabled();
  expect(services.decisionCalls.map((call) => call.body)).toEqual([
    { expectedVersion: 5, outcome: 'REPAIR' },
    { expectedVersion: 6, outcome: 'REPAIR' },
  ]);
});

test('discovers a saved decision on manual refresh after losing its response without repeating the write', async ({
  page,
  services,
}) => {
  let recorded = false;
  services.getClaimDetails = (route) =>
    route.fulfill({
      json: {
        ...claim,
        status: recorded ? 'RESOLVED' : 'DECISION_PENDING',
        version: recorded ? 6 : 5,
        resolvedAt: recorded ? decisionTime : null,
      },
    });
  services.recordDecision = (route) => {
    recorded = true;
    return route.abort('failed');
  };
  await open(page);
  await form(page)
    .getByLabel('Outcome', { exact: true })
    .selectOption('REJECTION');
  await form(page).getByLabel('Rejection reason', { exact: true }).fill(reason);
  await submit(page).click();
  await expect(form(page).getByRole('alert')).toContainText(
    'Unable to confirm decision recording',
  );
  await expect(submit(page)).toBeDisabled();
  await details(page).getByRole('button', { name: 'Refresh details' }).click();
  await expect(
    details(page)
      .locator('dt')
      .filter({ hasText: /^Status$/ })
      .locator('..')
      .getByRole('definition')
      .filter({ hasText: /^Resolved$/ }),
  ).toBeVisible();
  await expect(form(page)).toHaveCount(0);
  expect(services.decisionCalls).toHaveLength(1);
});

for (const action of ['close', 'sign out']) {
  test(`ignores late decision success after ${action}`, async ({
    page,
    services,
  }) => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    services.recordDecision = async (route) => {
      await gate;
      await route.fulfill({
        status: 201,
        json: {
          id: claim.id,
          status: 'ACTION_IN_PROGRESS',
          version: 6,
          resolvedAt: null,
          decision: {
            id: decisionId,
            decidedById: fictionalStaff.staffId,
            outcome: 'REPAIR',
            rejectionReason: null,
            createdAt: decisionTime,
          },
        },
      });
    };
    await open(page);
    await submit(page).click();
    await expect.poll(() => services.decisionCalls.length).toBe(1);
    if (action === 'close')
      await details(page)
        .getByRole('button', { name: 'Back from claim details' })
        .click();
    else
      await page.getByRole('button', { name: 'Sign out', exact: true }).click();
    await expect(details(page)).toHaveCount(0);
    // Returning to Claims mounts a fresh list. Let that navigation finish before
    // measuring whether the delayed mutation causes an additional refresh.
    if (action === 'close')
      await expect(
        page
          .getByRole('region', { name: 'Claims', exact: true })
          .getByRole('button', { name: 'Refresh claims', exact: true }),
      ).toBeEnabled();
    const before = {
      details: services.claimDetailCalls.length,
      list: services.claimListCalls.length,
    };
    const response = page.waitForResponse((response) =>
      response.url().endsWith('/decision'),
    );
    release();
    await (await response).finished();
    await page.evaluate(
      () =>
        new Promise<void>((resolve) => requestAnimationFrame(() => resolve())),
    );
    await expect(details(page)).toHaveCount(0);
    expect(services.claimDetailCalls).toHaveLength(before.details);
    expect(services.claimListCalls).toHaveLength(before.list);
  });
}

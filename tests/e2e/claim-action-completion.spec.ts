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
  status: 'ACTION_IN_PROGRESS',
  version: 6,
  assignedAssessor: {
    id: fictionalStaff.staffId,
    displayName: 'Fictional Warehouse Staff',
  },
  decision: {
    id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    outcome: 'REPAIR',
    rejectionReason: null,
    createdAt: '2026-12-04T04:00:00.000Z',
    decidedBy: { id: fictionalStaff.staffId, displayName: 'Fictional Admin' },
  },
};
const completionDetails =
  'Fictional repair completed.\nDevice tested successfully.';
const resolvedAt = '2026-12-04T05:00:00.123Z';
const response = { id: claim.id, status: 'RESOLVED', version: 7, resolvedAt };
function details(page: Page) {
  return page.getByRole('region', { name: 'Claim details', exact: true });
}
function form(page: Page) {
  return details(page)
    .getByRole('region', { name: 'Next action', exact: true })
    .getByRole('form', {
      name: 'Complete repair or replacement',
    });
}
function button(page: Page) {
  return form(page).getByRole('button', {
    name: 'Complete action',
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
function successfulCompletion(
  services: MockServices,
  outcome = 'REPAIR',
  loseResponse = false,
) {
  let completed = false;
  services.getClaimDetails = (route) =>
    route.fulfill({
      json: {
        ...claim,
        decision: { ...claim.decision, outcome },
        completion: completed
          ? {
              completionDetails,
              completedAt: resolvedAt,
              completedBy: {
                id: fictionalStaff.staffId,
                displayName: 'Fictional Completing Staff',
              },
            }
          : null,
        ...(completed ? response : {}),
      },
    });
  services.getClaims = (route) => {
    if (
      completed &&
      new URL(route.request().url()).searchParams.get('status') ===
        'ACTION_IN_PROGRESS'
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
            status: completed ? 'RESOLVED' : 'ACTION_IN_PROGRESS',
          },
        ],
      },
    });
  };
  services.getClaimHistory = (route) =>
    route.fulfill({
      json: completed
        ? [
            {
              ...fictionalClaimHistory[0],
              id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
              claimVersion: 7,
              action: 'ACTION_COMPLETED',
              fromStatus: 'ACTION_IN_PROGRESS',
              toStatus: 'RESOLVED',
              actor: {
                id: fictionalStaff.staffId,
                displayName: 'Fictional Completing Staff',
              },
              changes: {
                decisionId: claim.decision.id,
                outcome,
                completionDetails,
                resolvedAt,
              },
            },
            ...fictionalClaimHistory,
          ]
        : fictionalClaimHistory,
    });
  services.completeAction = (route) => {
    completed = true;
    return loseResponse
      ? route.abort('failed')
      : route.fulfill({ json: response });
  };
}

for (const role of ['ADMIN', 'WAREHOUSE_STAFF']) {
  for (const outcome of ['REPAIR', 'REPLACEMENT']) {
    test(`completes ${outcome} as ${role} and refreshes details, history and list`, async ({
      page,
      services,
    }) => {
      services.staff = (route) =>
        route.fulfill({ json: { ...fictionalStaff, role } });
      successfulCompletion(services, outcome);
      await open(page);
      const before = {
        details: services.claimDetailCalls.length,
        list: services.claimListCalls.length,
        history: services.claimHistoryCalls.length,
      };
      await form(page)
        .getByLabel('Completion details', { exact: true })
        .fill(` \n${completionDetails}\t `);
      await button(page).click();
      await expect(form(page)).toHaveCount(0);
      await expect(
        details(page)
          .getByRole('group', { name: 'Claim facts', exact: true })
          .getByRole('definition')
          .filter({ hasText: /^Resolved$/ }),
      ).toBeVisible();
      await expect(
        details(page)
          .getByRole('group', { name: 'Claim facts', exact: true })
          .locator('time')
          .last(),
      ).toHaveAttribute('datetime', resolvedAt);
      await expect(
        details(page).getByRole('heading', {
          name: 'Action completed',
          exact: true,
        }),
      ).toBeVisible();
      const latestHistory = details(page)
        .getByRole('list', { name: 'History events' })
        .getByRole('listitem')
        .first();
      await latestHistory
        .getByText('Recorded changes', { exact: true })
        .click();
      await expect(
        latestHistory.getByText(completionDetails, { exact: true }),
      ).toBeVisible();
      await expect(
        page
          .getByRole('region', { name: 'Action completion', exact: true })
          .getByText(completionDetails, { exact: true }),
      ).toBeVisible();
      await page.getByRole('link', { name: 'Claims', exact: true }).click();
      await expect(
        page
          .getByRole('region', { name: 'Claims', exact: true })
          .getByRole('cell', { name: 'Resolved', exact: true }),
      ).toBeVisible();
      await page.goBack();
      await expect(
        details(page).getByRole('group', { name: 'Claim facts', exact: true }),
      ).toBeVisible();
      expect(services.actionCompletionCalls).toEqual([
        {
          url: `http://127.0.0.1:3002/api/claims/${claim.id}/action/complete`,
          method: 'PATCH',
          authorization: `Bearer ${services.session.access_token}`,
          contentType: 'application/json',
          body: { expectedVersion: 6, completionDetails },
        },
      ]);
      expect(services.claimDetailCalls.length).toBeGreaterThan(before.details);
      expect(services.claimHistoryCalls.length).toBeGreaterThan(before.history);
      expect(services.claimListCalls.length).toBeGreaterThan(before.list);
    });
  }
}
test('removes a resolved claim from the active-action filter after returning to the filtered list', async ({
  page,
  services,
}) => {
  successfulCompletion(services);
  await signIn(page, '/claims');
  await page
    .getByLabel('Claim status', { exact: true })
    .selectOption('ACTION_IN_PROGRESS');
  await page
    .getByRole('region', { name: 'Claims', exact: true })
    .getByRole('button', { name: claim.id, exact: true })
    .click();
  await form(page).getByLabel('Completion details').fill(completionDetails);
  await button(page).click();
  await expect(
    details(page).getByRole('group', { name: 'Claim facts', exact: true }),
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
      .getByRole('group', { name: 'Claim facts', exact: true })
      .getByRole('definition')
      .filter({ hasText: /^Resolved$/ }),
  ).toBeVisible();
});
for (const role of ['STORE_STAFF', 'SUPPORT_STAFF']) {
  test(`hides completion controls for ${role}`, async ({ page, services }) => {
    services.staff = (route) =>
      route.fulfill({ json: { ...fictionalStaff, role } });
    await open(page);
    await expect(
      details(page).getByRole('group', { name: 'Claim facts', exact: true }),
    ).toBeVisible();
    await expect(form(page)).toHaveCount(0);
    expect(services.actionCompletionCalls).toHaveLength(0);
  });
}
for (const assignedAssessor of [
  null,
  { ...claim.assignedAssessor, id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc' },
]) {
  test(`hides controls from warehouse staff for ${assignedAssessor === null ? 'unassigned' : 'another assessor'} claims`, async ({
    page,
    services,
  }) => {
    services.staff = (route) =>
      route.fulfill({ json: { ...fictionalStaff, role: 'WAREHOUSE_STAFF' } });
    services.getClaimDetails = (route) =>
      route.fulfill({ json: { ...claim, assignedAssessor } });
    await open(page);
    await expect(
      details(page).getByRole('group', { name: 'Claim facts', exact: true }),
    ).toBeVisible();
    await expect(form(page)).toHaveCount(0);
  });
}
test('allows admin completion even without an assigned assessor', async ({
  page,
  services,
}) => {
  services.getClaimDetails = (route) =>
    route.fulfill({ json: { ...claim, assignedAssessor: null } });
  await open(page);
  await expect(form(page)).toBeVisible();
});
for (const status of [
  'SUBMITTED',
  'ASSESSMENT',
  'DECISION_PENDING',
  'RESOLVED',
]) {
  test(`hides completion controls for ${status}`, async ({
    page,
    services,
  }) => {
    services.getClaimDetails = (route) =>
      route.fulfill({ json: { ...claim, status } });
    await open(page);
    await expect(
      details(page).getByRole('group', { name: 'Claim facts', exact: true }),
    ).toBeVisible();
    await expect(form(page)).toHaveCount(0);
  });
}
for (const decision of [
  null,
  {
    ...claim.decision,
    outcome: 'REJECTION',
    rejectionReason: 'Fictional reason.',
  },
]) {
  test(`hides completion controls with ${decision === null ? 'no decision' : 'a rejection'}`, async ({
    page,
    services,
  }) => {
    services.getClaimDetails = (route) =>
      route.fulfill({ json: { ...claim, decision } });
    await open(page);
    await expect(
      details(page).getByRole('group', { name: 'Claim facts', exact: true }),
    ).toBeVisible();
    await expect(form(page)).toHaveCount(0);
  });
}
test('uses the refreshed version after a conflict', async ({
  page,
  services,
}) => {
  services.completeAction = (route) => route.fulfill({ status: 409 });
  await open(page);
  await form(page).getByLabel('Completion details').fill(completionDetails);
  await button(page).click();
  await expect(form(page).getByRole('alert')).toContainText(
    'Refresh the claim',
  );
  await expect(button(page)).toBeDisabled();
  services.getClaimDetails = (route) =>
    route.fulfill({ json: { ...claim, version: 7 } });
  await details(page).getByRole('button', { name: 'Refresh details' }).click();
  await form(page).getByLabel('Completion details').fill(completionDetails);
  await button(page).click();
  await expect(form(page).getByRole('alert')).toBeVisible();
  expect(services.actionCompletionCalls.map((call) => call.body)).toEqual([
    { expectedVersion: 6, completionDetails },
    { expectedVersion: 7, completionDetails },
  ]);
});
test('discovers saved completion after a lost response without repeating the write', async ({
  page,
  services,
}) => {
  successfulCompletion(services, 'REPAIR', true);
  await open(page);
  await form(page).getByLabel('Completion details').fill(completionDetails);
  await button(page).click();
  await expect(form(page).getByRole('alert')).toContainText(
    'Unable to confirm action completion',
  );
  await expect(button(page)).toBeDisabled();
  await details(page).getByRole('button', { name: 'Refresh details' }).click();
  await expect(
    details(page)
      .getByRole('group', { name: 'Claim facts', exact: true })
      .getByRole('definition')
      .filter({ hasText: /^Resolved$/ }),
  ).toBeVisible();
  await expect(form(page)).toHaveCount(0);
  expect(services.actionCompletionCalls).toHaveLength(1);
});
for (const action of ['close', 'sign out']) {
  test(`ignores late completion success after ${action}`, async ({
    page,
    services,
  }) => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    services.completeAction = async (route) => {
      await gate;
      await route.fulfill({ json: response });
    };
    await open(page);
    await form(page).getByLabel('Completion details').fill(completionDetails);
    await button(page).click();
    await expect.poll(() => services.actionCompletionCalls.length).toBe(1);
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
    const pendingResponse = page.waitForResponse((response) =>
      response.url().endsWith('/action/complete'),
    );
    release();
    await (await pendingResponse).finished();
    await page.evaluate(
      () =>
        new Promise<void>((resolve) => requestAnimationFrame(() => resolve())),
    );
    expect(services.claimDetailCalls).toHaveLength(before.details);
    expect(services.claimListCalls).toHaveLength(before.list);
  });
}

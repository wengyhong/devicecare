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
  status: 'ASSESSMENT',
  version: 4,
  assignedAssessor: {
    id: fictionalStaff.staffId,
    displayName: 'Fictional Warehouse Staff',
  },
};
const findings =
  'Fictional device does not power on.\nCharging port is damaged.';
const assessment = {
  id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  assessorId: fictionalStaff.staffId,
  findings,
  createdAt: '2026-12-04T04:00:00.123Z',
};
function details(page: Page) {
  return page.getByRole('region', { name: 'Claim details', exact: true });
}
function form(page: Page) {
  return details(page)
    .getByRole('region', { name: 'Next action', exact: true })
    .getByRole('form', { name: 'Complete assessment' });
}
function submit(page: Page) {
  return form(page).getByRole('button', {
    name: 'Complete assessment',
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
    route.fulfill({ json: { ...fictionalStaff, role: 'WAREHOUSE_STAFF' } });
  services.getClaimDetails = (route) => route.fulfill({ json: claim });
  services.getClaims = (route) =>
    route.fulfill({
      json: {
        ...fictionalClaimList,
        items: [{ ...fictionalClaimList.items[0], status: 'ASSESSMENT' }],
      },
    });
});

function successfulCompletion(services: MockServices) {
  let completed = false;
  services.getClaimDetails = (route) =>
    route.fulfill({
      json: {
        ...claim,
        status: completed ? 'DECISION_PENDING' : 'ASSESSMENT',
        version: completed ? 5 : 4,
        assessment: completed
          ? {
              ...assessment,
              assessor: {
                id: fictionalStaff.staffId,
                displayName: 'Fictional Warehouse Staff',
              },
            }
          : null,
      },
    });
  services.getClaims = (route) => {
    if (
      completed &&
      new URL(route.request().url()).searchParams.get('status') === 'ASSESSMENT'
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
            status: completed ? 'DECISION_PENDING' : 'ASSESSMENT',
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
              claimVersion: 5,
              action: 'ASSESSMENT_COMPLETED',
              fromStatus: 'ASSESSMENT',
              toStatus: 'DECISION_PENDING',
              actor: {
                id: fictionalStaff.staffId,
                displayName: 'Fictional Warehouse Staff',
              },
              changes: { assessmentId: assessment.id, findings },
            },
            ...fictionalClaimHistory,
          ]
        : fictionalClaimHistory,
    });
  services.completeAssessment = (route) => {
    completed = true;
    return route.fulfill({
      json: {
        id: claim.id,
        status: 'DECISION_PENDING',
        version: 5,
        assignedAssessorId: fictionalStaff.staffId,
        assessment,
      },
    });
  };
}

test('completes the assessment and reloads details, latest history and the work queue', async ({
  page,
  services,
}) => {
  successfulCompletion(services);
  await open(page);
  await form(page).getByLabel('Assessment findings').fill(`  ${findings}  `);
  const before = {
    details: services.claimDetailCalls.length,
    history: services.claimHistoryCalls.length,
    list: services.claimListCalls.length,
  };
  await submit(page).click();
  await expect(
    details(page)
      .getByRole('group', { name: 'Claim facts', exact: true })
      .getByText('Decision pending', { exact: true }),
  ).toBeVisible();
  await expect(form(page)).toHaveCount(0);
  const savedAssessment = details(page).getByRole('region', {
    name: 'Assessment',
    exact: true,
  });
  await expect(savedAssessment.getByRole('definition').first()).toHaveText(
    findings,
  );
  await expect(
    savedAssessment.getByText('Fictional Warehouse Staff', { exact: true }),
  ).toBeVisible();
  await expect(savedAssessment.locator('time')).toHaveAttribute(
    'datetime',
    assessment.createdAt,
  );
  await expect(
    details(page).getByRole('heading', {
      name: 'Assessment completed',
      exact: true,
    }),
  ).toBeVisible();
  await page.getByRole('link', { name: 'Claims', exact: true }).click();
  await expect(
    page
      .getByRole('region', { name: 'Claims', exact: true })
      .getByRole('cell', { name: 'Decision pending', exact: true }),
  ).toBeVisible();
  await page.goBack();
  await expect(
    details(page).getByRole('group', { name: 'Claim facts', exact: true }),
  ).toBeVisible();
  expect(services.assessmentCompletionCalls).toEqual([
    {
      url: `http://127.0.0.1:3002/api/claims/${claim.id}/assessment/complete`,
      method: 'PATCH',
      authorization: `Bearer ${services.session.access_token}`,
      contentType: 'application/json',
      body: { expectedVersion: 4, findings },
    },
  ]);
  expect(services.claimDetailCalls.length).toBeGreaterThan(before.details);
  expect(services.claimHistoryCalls.length).toBeGreaterThan(before.history);
  expect(services.claimListCalls.length).toBeGreaterThan(before.list);
});

test('removes the completed claim from an Assessment-filtered queue after returning to the filtered list', async ({
  page,
  services,
}) => {
  successfulCompletion(services);
  await signIn(page, '/claims');
  await page
    .getByLabel('Claim status', { exact: true })
    .selectOption('ASSESSMENT');
  await page
    .getByRole('region', { name: 'Claims', exact: true })
    .getByRole('button', { name: claim.id, exact: true })
    .click();
  await form(page).getByLabel('Assessment findings').fill(findings);
  await submit(page).click();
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
      .getByText('Decision pending', { exact: true }),
  ).toBeVisible();
});

for (const role of ['ADMIN', 'STORE_STAFF', 'SUPPORT_STAFF']) {
  test(`hides findings entry for ${role} even when its staff ID matches`, async ({
    page,
    services,
  }) => {
    services.staff = (route) =>
      route.fulfill({ json: { ...fictionalStaff, role } });
    await open(page);
    await expect(
      details(page).getByRole('group', { name: 'Claim facts', exact: true }),
    ).toBeVisible();
    await expect(form(page)).toHaveCount(0);
    expect(services.assessmentCompletionCalls).toEqual([]);
  });
}
for (const status of [
  'SUBMITTED',
  'DECISION_PENDING',
  'ACTION_IN_PROGRESS',
  'RESOLVED',
]) {
  test(`hides findings entry for ${status}`, async ({ page, services }) => {
    services.getClaimDetails = (route) =>
      route.fulfill({ json: { ...claim, status } });
    await open(page);
    await expect(
      details(page).getByRole('group', { name: 'Claim facts', exact: true }),
    ).toBeVisible();
    await expect(form(page)).toHaveCount(0);
  });
}
for (const assignedAssessor of [
  null,
  {
    id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
    displayName: 'Another Assessor',
  },
]) {
  test(`hides findings entry for an unassigned or other-assessor claim: ${JSON.stringify(assignedAssessor)}`, async ({
    page,
    services,
  }) => {
    services.getClaimDetails = (route) =>
      route.fulfill({ json: { ...claim, assignedAssessor } });
    await open(page);
    await expect(
      details(page).getByRole('group', { name: 'Claim facts', exact: true }),
    ).toBeVisible();
    await expect(form(page)).toHaveCount(0);
  });
}

test('reloads the expected version after conflict recovery before a deliberate resubmission', async ({
  page,
  services,
}) => {
  services.completeAssessment = (route) => route.fulfill({ status: 409 });
  await open(page);
  await form(page).getByLabel('Assessment findings').fill(findings);
  await submit(page).click();
  await expect(form(page).getByRole('alert')).toContainText(
    'Refresh the claim',
  );
  await expect(submit(page)).toBeDisabled();
  services.getClaimDetails = (route) =>
    route.fulfill({ json: { ...claim, version: 5 } });
  await details(page).getByRole('button', { name: 'Refresh details' }).click();
  await form(page).getByLabel('Assessment findings').fill(findings);
  await submit(page).click();
  await expect(form(page).getByRole('alert')).toBeVisible();
  expect(services.assessmentCompletionCalls.map((call) => call.body)).toEqual([
    { expectedVersion: 4, findings },
    { expectedVersion: 5, findings },
  ]);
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
    services.completeAssessment = async (route) => {
      await gate;
      await route.fulfill({
        json: {
          id: claim.id,
          status: 'DECISION_PENDING',
          version: 5,
          assignedAssessorId: fictionalStaff.staffId,
          assessment,
        },
      });
    };
    await open(page);
    await form(page).getByLabel('Assessment findings').fill(findings);
    await submit(page).click();
    await expect.poll(() => services.assessmentCompletionCalls.length).toBe(1);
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
      response.url().endsWith('/assessment/complete'),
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

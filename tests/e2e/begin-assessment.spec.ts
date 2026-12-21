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
  version: 3,
  assignedAssessor: {
    id: fictionalStaff.staffId,
    displayName: 'Fictional Warehouse Staff',
  },
};
function details(page: Page) {
  return page.getByRole('region', { name: 'Claim details', exact: true });
}
function beginButton(page: Page) {
  return details(page).getByRole('button', {
    name: 'Begin assessment',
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
});

function successfulStart(services: MockServices) {
  let started = false;
  services.getClaimDetails = (route) =>
    route.fulfill({
      json: {
        ...claim,
        status: started ? 'ASSESSMENT' : 'SUBMITTED',
        version: started ? 4 : 3,
      },
    });
  services.getClaims = (route) => {
    const filter = new URL(route.request().url()).searchParams.get('status');
    if (started && filter === 'SUBMITTED')
      return route.fulfill({
        json: { ...fictionalClaimList, items: [], total: 0 },
      });
    return route.fulfill({
      json: {
        ...fictionalClaimList,
        items: [
          {
            ...fictionalClaimList.items[0],
            status: started ? 'ASSESSMENT' : 'SUBMITTED',
          },
        ],
      },
    });
  };
  services.getClaimHistory = (route) =>
    route.fulfill({
      json: started
        ? [
            {
              ...fictionalClaimHistory[0],
              id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
              claimVersion: 4,
              action: 'ASSESSMENT_STARTED',
              fromStatus: 'SUBMITTED',
              toStatus: 'ASSESSMENT',
              actor: {
                id: fictionalStaff.staffId,
                displayName: 'Fictional Warehouse Staff',
              },
              changes: { assignedAssessorId: fictionalStaff.staffId },
            },
            ...fictionalClaimHistory,
          ]
        : fictionalClaimHistory,
    });
  services.beginAssessment = (route) => {
    started = true;
    return route.fulfill({
      json: {
        id: claim.id,
        status: 'ASSESSMENT',
        version: 4,
        assignedAssessorId: fictionalStaff.staffId,
      },
    });
  };
}

test('starts the assigned claim and refreshes details, history and the work queue', async ({
  page,
  services,
}) => {
  successfulStart(services);
  await open(page);
  await expect(beginButton(page)).toBeEnabled();
  const before = {
    details: services.claimDetailCalls.length,
    history: services.claimHistoryCalls.length,
    list: services.claimListCalls.length,
  };
  await beginButton(page).click();
  await expect(
    details(page)
      .getByRole('group', { name: 'Claim facts', exact: true })
      .getByText('Assessment', { exact: true }),
  ).toBeVisible();
  await expect(
    details(page).getByRole('heading', {
      name: 'Assessment started',
      exact: true,
    }),
  ).toBeVisible();
  await expect(beginButton(page)).toHaveCount(0);
  await page.getByRole('link', { name: 'Claims', exact: true }).click();
  await expect(
    page
      .getByRole('region', { name: 'Claims', exact: true })
      .getByRole('cell', { name: 'Assessment', exact: true }),
  ).toBeVisible();
  await page.goBack();
  await expect(
    details(page).getByRole('group', { name: 'Claim facts', exact: true }),
  ).toBeVisible();
  expect(services.assessmentStartCalls).toEqual([
    {
      url: `http://127.0.0.1:3002/api/claims/${claim.id}/assessment/start`,
      method: 'PATCH',
      authorization: `Bearer ${services.session.access_token}`,
      contentType: 'application/json',
      body: { expectedVersion: 3 },
    },
  ]);
  expect(services.claimDetailCalls.length).toBeGreaterThan(before.details);
  expect(services.claimHistoryCalls.length).toBeGreaterThan(before.history);
  expect(services.claimListCalls.length).toBeGreaterThan(before.list);
});

test('removes the started claim from a Submitted-filtered queue after returning to the filtered list', async ({
  page,
  services,
}) => {
  successfulStart(services);
  await signIn(page, '/claims');
  await page
    .getByLabel('Claim status', { exact: true })
    .selectOption('SUBMITTED');
  await page
    .getByRole('region', { name: 'Claims', exact: true })
    .getByRole('button', { name: claim.id, exact: true })
    .click();
  await beginButton(page).click();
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
      .getByText('Assessment', { exact: true }),
  ).toBeVisible();
  expect(services.assessmentStartCalls).toHaveLength(1);
});

for (const role of ['ADMIN', 'STORE_STAFF', 'SUPPORT_STAFF']) {
  test(`does not show a begin button for ${role} even if its staff ID matches`, async ({
    page,
    services,
  }) => {
    services.staff = (route) =>
      route.fulfill({ json: { ...fictionalStaff, role } });
    await open(page);
    await expect(
      details(page).getByRole('group', { name: 'Claim facts', exact: true }),
    ).toBeVisible();
    await expect(beginButton(page)).toHaveCount(0);
    expect(services.assessmentStartCalls).toEqual([]);
  });
}
for (const status of [
  'ASSESSMENT',
  'DECISION_PENDING',
  'ACTION_IN_PROGRESS',
  'RESOLVED',
]) {
  test(`does not show a begin button for ${status}`, async ({
    page,
    services,
  }) => {
    services.getClaimDetails = (route) =>
      route.fulfill({ json: { ...claim, status } });
    await open(page);
    await expect(
      details(page).getByRole('group', { name: 'Claim facts', exact: true }),
    ).toBeVisible();
    await expect(beginButton(page)).toHaveCount(0);
    expect(services.assessmentStartCalls).toEqual([]);
  });
}
for (const assignedAssessor of [
  null,
  {
    id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
    displayName: 'Another Assessor',
  },
]) {
  test(`hides begin controls for an unassigned or another-assessor claim: ${JSON.stringify(assignedAssessor)}`, async ({
    page,
    services,
  }) => {
    services.getClaimDetails = (route) =>
      route.fulfill({ json: { ...claim, assignedAssessor } });
    await open(page);
    await expect(
      details(page).getByRole('group', { name: 'Claim facts', exact: true }),
    ).toBeVisible();
    await expect(beginButton(page)).toHaveCount(0);
  });
}

test('blocks repeated clicks while the write is pending', async ({
  page,
  services,
}) => {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  services.beginAssessment = async (route) => {
    await gate;
    await route.fulfill({ status: 409 });
  };
  await open(page);
  await beginButton(page).click();
  const pending = details(page).getByRole('button', {
    name: 'Starting assessment',
  });
  await expect(pending).toBeDisabled();
  await pending.evaluate((button: HTMLButtonElement) => {
    button.click();
    button.click();
  });
  release();
  await expect(details(page).getByRole('alert')).toContainText(
    'Refresh the claim',
  );
  expect(services.assessmentStartCalls).toHaveLength(1);
});

for (const [status, message] of [
  [
    400,
    'The assessment request is invalid. Refresh the claim before trying again.',
  ],
  [401, 'Your session could not be verified. Please sign in again.'],
  [403, 'Only the assigned warehouse staff member can begin assessment.'],
  [
    404,
    'The claim could not be found in your assigned work. Refresh the claim before trying again.',
  ],
  [
    409,
    'The claim has changed or assessment has already begun. Refresh the claim before trying again.',
  ],
  [
    500,
    'Unable to confirm assessment start. Refresh the claim before trying again.',
  ],
  [
    503,
    'Unable to confirm assessment start. Refresh the claim before trying again.',
  ],
] as const) {
  test(`handles ${status} without automatically retrying or changing the displayed status`, async ({
    page,
    services,
  }) => {
    services.beginAssessment = (route) => route.fulfill({ status });
    await open(page);
    await expect(beginButton(page)).toBeEnabled();
    const before = services.claimDetailCalls.length;
    await beginButton(page).click();
    await expect(details(page).getByRole('alert')).toHaveText(message);
    await expect(beginButton(page)).toBeDisabled();
    await expect(
      details(page)
        .getByRole('group', { name: 'Claim facts', exact: true })
        .getByRole('definition')
        .filter({ hasText: /^Submitted$/ }),
    ).toBeVisible();
    expect(services.assessmentStartCalls).toHaveLength(1);
    expect(services.claimDetailCalls).toHaveLength(before);
  });
}

for (const failure of ['network', 'JSON', 'schema']) {
  test(`requires refresh after an uncertain ${failure} outcome`, async ({
    page,
    services,
  }) => {
    services.beginAssessment = (route) => {
      if (failure === 'network') return route.abort('failed');
      if (failure === 'JSON')
        return route.fulfill({ contentType: 'application/json', body: '{' });
      return route.fulfill({
        json: {
          id: claim.id,
          status: 'SUBMITTED',
          version: 4,
          assignedAssessorId: fictionalStaff.staffId,
        },
      });
    };
    await open(page);
    await beginButton(page).click();
    await expect(details(page).getByRole('alert')).toHaveText(
      'Unable to confirm assessment start. Refresh the claim before trying again.',
    );
    await expect(beginButton(page)).toBeDisabled();
    expect(services.assessmentStartCalls).toHaveLength(1);
  });
}

test('uses the freshly loaded version after a conflict and manual refresh', async ({
  page,
  services,
}) => {
  services.beginAssessment = (route) => route.fulfill({ status: 409 });
  await open(page);
  await beginButton(page).click();
  await expect(beginButton(page)).toBeDisabled();
  services.getClaimDetails = (route) =>
    route.fulfill({ json: { ...claim, version: 4 } });
  await details(page).getByRole('button', { name: 'Refresh details' }).click();
  await expect(beginButton(page)).toBeEnabled();
  await beginButton(page).click();
  await expect(beginButton(page)).toBeDisabled();
  expect(services.assessmentStartCalls.map((call) => call.body)).toEqual([
    { expectedVersion: 3 },
    { expectedVersion: 4 },
  ]);
});

test('discovers a saved transition on refresh after its response was lost', async ({
  page,
  services,
}) => {
  let started = false;
  services.getClaimDetails = (route) =>
    route.fulfill({
      json: {
        ...claim,
        status: started ? 'ASSESSMENT' : 'SUBMITTED',
        version: started ? 4 : 3,
      },
    });
  services.beginAssessment = (route) => {
    started = true;
    return route.abort('failed');
  };
  await open(page);
  await beginButton(page).click();
  await expect(details(page).getByRole('alert')).toContainText(
    'Unable to confirm assessment start',
  );
  await expect(beginButton(page)).toBeDisabled();
  await details(page).getByRole('button', { name: 'Refresh details' }).click();
  await expect(
    details(page)
      .getByRole('group', { name: 'Claim facts', exact: true })
      .getByText('Assessment', { exact: true }),
  ).toBeVisible();
  await expect(beginButton(page)).toHaveCount(0);
  expect(services.assessmentStartCalls).toHaveLength(1);
});

test('ignores an old claim write response after another claim is selected', async ({
  page,
  services,
}) => {
  const otherId = '88888888-8888-4888-8888-888888888888';
  services.getClaims = (route) =>
    route.fulfill({
      json: {
        ...fictionalClaimList,
        total: 2,
        items: [
          fictionalClaimList.items[0],
          { ...fictionalClaimList.items[0], id: otherId },
        ],
      },
    });
  services.getClaimDetails = (route) =>
    route.fulfill({
      json: route.request().url().endsWith(claim.id)
        ? claim
        : { ...claim, id: otherId, version: 5 },
    });
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  services.beginAssessment = async (route) => {
    await gate;
    await route.fulfill({
      json: {
        id: claim.id,
        status: 'ASSESSMENT',
        version: 4,
        assignedAssessorId: fictionalStaff.staffId,
      },
    });
  };
  await open(page);
  await beginButton(page).click();
  await expect.poll(() => services.assessmentStartCalls.length).toBe(1);
  await page.getByRole('link', { name: 'Claims', exact: true }).click();
  await page
    .getByRole('region', { name: 'Claims', exact: true })
    .getByRole('button', { name: otherId, exact: true })
    .click();
  await expect(details(page).getByRole('definition').first()).toHaveText(
    otherId,
  );
  await expect(beginButton(page)).toBeEnabled();
  const before = services.claimDetailCalls.length;
  const response = page.waitForResponse((response) =>
    response.url().endsWith('/assessment/start'),
  );
  release();
  await (await response).finished();
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => requestAnimationFrame(() => resolve())),
  );
  await expect(details(page).getByRole('definition').first()).toHaveText(
    otherId,
  );
  expect(services.claimDetailCalls).toHaveLength(before);
  expect(services.assessmentStartCalls).toHaveLength(1);
});

for (const action of ['close', 'sign out']) {
  test(`ignores late success after ${action}`, async ({ page, services }) => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    services.beginAssessment = async (route) => {
      await gate;
      await route.fulfill({
        json: {
          id: claim.id,
          status: 'ASSESSMENT',
          version: 4,
          assignedAssessorId: fictionalStaff.staffId,
        },
      });
    };
    await open(page);
    await beginButton(page).click();
    await expect.poll(() => services.assessmentStartCalls.length).toBe(1);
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
      response.url().endsWith('/assessment/start'),
    );
    release();
    await response;
    await expect(details(page)).toHaveCount(0);
    expect(services.claimDetailCalls).toHaveLength(before.details);
    expect(services.claimListCalls).toHaveLength(before.list);
  });
}

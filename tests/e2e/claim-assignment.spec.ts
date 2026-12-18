import type { Page } from '@playwright/test';
import {
  test,
  expect,
  signIn,
  fictionalStaff,
  fictionalClaimDetails,
  fictionalClaimHistory,
} from './helpers/auth-mock.js';

const claim = fictionalClaimDetails;
const assessorA = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const assessorB = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
function form(page: Page) {
  return page.getByRole('form', { name: 'Assign warehouse assessor' });
}
function details(page: Page) {
  return page.getByRole('region', { name: 'Claim details', exact: true });
}
async function open(page: Page) {
  await signIn(page, '/claims');
  await page
    .getByRole('region', { name: 'Claims', exact: true })
    .getByRole('button', { name: claim.id, exact: true })
    .click();
}

for (const role of ['STORE_STAFF', 'WAREHOUSE_STAFF', 'SUPPORT_STAFF']) {
  test(`does not mount assignment controls or request the directory for ${role}`, async ({
    page,
    services,
  }) => {
    services.staff = (route) =>
      route.fulfill({ json: { ...fictionalStaff, role } });
    await open(page);
    await expect(
      details(page)
        .getByRole('group', { name: 'Claim facts', exact: true })
        .getByText(claim.description, { exact: true }),
    ).toBeVisible();
    await expect(form(page)).toHaveCount(0);
    expect(services.assessorDirectoryCalls).toEqual([]);
    expect(services.assignmentCalls).toEqual([]);
  });
}

for (const status of [
  'ASSESSMENT',
  'DECISION_PENDING',
  'ACTION_IN_PROGRESS',
  'RESOLVED',
]) {
  test(`hides assignment for an admin viewing ${status}`, async ({
    page,
    services,
  }) => {
    services.staff = (route) =>
      route.fulfill({ json: { ...fictionalStaff, role: 'ADMIN' } });
    services.getClaimDetails = (route) =>
      route.fulfill({ json: { ...claim, status } });
    await open(page);
    await expect(
      details(page)
        .getByRole('group', { name: 'Claim facts', exact: true })
        .getByText(claim.description, { exact: true }),
    ).toBeVisible();
    await expect(form(page)).toHaveCount(0);
    expect(services.assessorDirectoryCalls).toEqual([]);
  });
}

test('does not load the admin directory before claim selection', async ({
  page,
  services,
}) => {
  services.staff = (route) =>
    route.fulfill({ json: { ...fictionalStaff, role: 'ADMIN' } });
  await signIn(page, '/claims');
  await expect(
    page
      .getByRole('region', { name: 'Claims', exact: true })
      .getByRole('table'),
  ).toBeVisible();
  await expect(form(page)).toHaveCount(0);
  expect(services.assessorDirectoryCalls).toEqual([]);
});

test('assigns, reloads details/history, and reassigns using the refreshed version', async ({
  page,
  services,
}) => {
  services.staff = (route) =>
    route.fulfill({ json: { ...fictionalStaff, role: 'ADMIN' } });
  let version = 1;
  let assignedAssessorId: string | null = null;
  const events: unknown[] = [...fictionalClaimHistory];
  services.getClaimDetails = (route) =>
    route.fulfill({
      json: {
        ...claim,
        version,
        assignedAssessor:
          assignedAssessorId === null
            ? null
            : {
                id: assignedAssessorId,
                displayName:
                  assignedAssessorId === assessorA
                    ? 'Fictional Assessor A'
                    : 'Fictional Assessor B',
              },
      },
    });
  services.getClaimHistory = (route) =>
    route.fulfill({ json: events.toReversed() });
  services.assignAssessor = async (route) => {
    const input = route.request().postDataJSON() as {
      assessorId: string;
      expectedVersion: number;
    };
    if (input.expectedVersion !== version) {
      await route.fulfill({ status: 409 });
      return;
    }
    const previousAssessorId = assignedAssessorId;
    assignedAssessorId = input.assessorId;
    version += 1;
    events.push({
      ...fictionalClaimHistory[0],
      id:
        version === 2
          ? 'cccccccc-cccc-4ccc-8ccc-cccccccccccc'
          : 'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
      claimVersion: version,
      action: 'ASSESSOR_ASSIGNED',
      fromStatus: 'SUBMITTED',
      actor: { id: fictionalStaff.staffId, displayName: 'Fictional Admin' },
      changes: { previousAssessorId, assignedAssessorId },
    });
    await route.fulfill({
      json: { id: claim.id, status: 'SUBMITTED', version, assignedAssessorId },
    });
  };
  await open(page);
  await expect(
    details(page).getByText('Not assigned', { exact: true }),
  ).toBeVisible();
  await form(page).getByRole('combobox').selectOption(assessorA);
  const initialDetails = services.claimDetailCalls.length;
  const initialHistory = services.claimHistoryCalls.length;
  await form(page)
    .getByRole('button', { name: 'Assign assessor', exact: true })
    .click();
  await expect(
    page.getByRole('heading', { name: 'Assessor assigned', exact: true }),
  ).toHaveCount(1);
  await expect(form(page).getByRole('combobox')).toHaveValue('');
  await expect(
    details(page)
      .getByRole('group', { name: 'Claim facts', exact: true })
      .getByText('Fictional Assessor A', { exact: true }),
  ).toBeVisible();
  expect(services.claimDetailCalls.length).toBeGreaterThan(initialDetails);
  expect(services.claimHistoryCalls.length).toBeGreaterThan(initialHistory);
  await form(page).getByRole('combobox').selectOption(assessorB);
  await form(page)
    .getByRole('button', { name: 'Assign assessor', exact: true })
    .click();
  await expect(
    page.getByRole('heading', { name: 'Assessor assigned', exact: true }),
  ).toHaveCount(2);
  await expect(
    details(page)
      .getByRole('group', { name: 'Claim facts', exact: true })
      .getByText('Fictional Assessor B', { exact: true }),
  ).toBeVisible();
  await expect(
    details(page)
      .getByRole('group', { name: 'Claim facts', exact: true })
      .getByText('Fictional Assessor A', { exact: true }),
  ).toHaveCount(0);
  expect(services.assignmentCalls.map((call) => call.body)).toEqual([
    { assessorId: assessorA, expectedVersion: 1 },
    { assessorId: assessorB, expectedVersion: 2 },
  ]);
  expect(
    services.assignmentCalls.every(
      (call) =>
        call.method === 'PATCH' &&
        call.url.endsWith(`/claims/${claim.id}/assessor`) &&
        call.authorization === `Bearer ${services.session.access_token}`,
    ),
  ).toBe(true);
  expect(
    services.assessorDirectoryCalls.every(
      (call) =>
        call.authorization === `Bearer ${services.session.access_token}`,
    ),
  ).toBe(true);
  expect(assignedAssessorId).toBe(assessorB);
});

test('requires manual refresh after a conflict and sends the newly loaded version', async ({
  page,
  services,
}) => {
  services.staff = (route) =>
    route.fulfill({ json: { ...fictionalStaff, role: 'ADMIN' } });
  let version = 1;
  services.getClaimDetails = (route) =>
    route.fulfill({ json: { ...claim, version } });
  services.assignAssessor = (route) => route.fulfill({ status: 409 });
  await open(page);
  await form(page).getByRole('combobox').selectOption(assessorA);
  await form(page)
    .getByRole('button', { name: 'Assign assessor', exact: true })
    .click();
  await expect(form(page).getByRole('alert')).toContainText(
    'Refresh the claim',
  );
  await expect(
    form(page).getByRole('button', { name: 'Assign assessor', exact: true }),
  ).toBeDisabled();
  version = 2;
  await details(page).getByRole('button', { name: 'Refresh details' }).click();
  await expect(form(page).getByRole('alert')).toHaveCount(0);
  await form(page).getByRole('combobox').selectOption(assessorB);
  await form(page)
    .getByRole('button', { name: 'Assign assessor', exact: true })
    .click();
  await expect(form(page).getByRole('alert')).toBeVisible();
  expect(services.assignmentCalls.map((call) => call.body)).toEqual([
    { assessorId: assessorA, expectedVersion: 1 },
    { assessorId: assessorB, expectedVersion: 2 },
  ]);
});

test('removes assignment controls when a refreshed claim has entered assessment', async ({
  page,
  services,
}) => {
  services.staff = (route) =>
    route.fulfill({ json: { ...fictionalStaff, role: 'ADMIN' } });
  await open(page);
  await expect(form(page).getByRole('combobox')).toBeVisible();
  services.getClaimDetails = (route) =>
    route.fulfill({ json: { ...claim, version: 2, status: 'ASSESSMENT' } });
  await details(page).getByRole('button', { name: 'Refresh details' }).click();
  await expect(
    details(page)
      .getByRole('group', { name: 'Claim facts', exact: true })
      .getByText('Assessment', { exact: true }),
  ).toBeVisible();
  await expect(form(page)).toHaveCount(0);
  expect(services.assignmentCalls).toEqual([]);
});

test('does not reopen closed details after a pending assignment completes', async ({
  page,
  services,
}) => {
  services.staff = (route) =>
    route.fulfill({ json: { ...fictionalStaff, role: 'ADMIN' } });
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  services.assignAssessor = async (route) => {
    await gate;
    await route.fulfill({
      json: {
        id: claim.id,
        status: 'SUBMITTED',
        version: 2,
        assignedAssessorId: assessorA,
      },
    });
  };
  await open(page);
  await form(page).getByRole('combobox').selectOption(assessorA);
  await form(page)
    .getByRole('button', { name: 'Assign assessor', exact: true })
    .click();
  await expect.poll(() => services.assignmentCalls.length).toBe(1);
  await details(page)
    .getByRole('button', { name: 'Back from claim details' })
    .click();
  release();
  await expect(details(page)).toHaveCount(0);
  expect(services.assignmentCalls).toHaveLength(1);
});

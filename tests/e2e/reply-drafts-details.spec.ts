import type { Page } from '@playwright/test';
import {
  test,
  expect,
  signIn,
  fictionalStaff,
  fictionalClaimDetails,
} from './helpers/auth-mock.js';

const endpoint = `http://127.0.0.1:3002/api/claims/${fictionalClaimDetails.id}/reply-drafts`;
const draft = {
  id: '11111111-1111-4111-8111-111111111111',
  claimId: fictionalClaimDetails.id,
  generatedById: fictionalStaff.staffId,
  reviewedById: null,
  subject: 'Fictional saved customer reply',
  body: 'Your claim awaits assessment.',
  references: [{ source: 'claim', field: 'status' }],
  reviewStatus: 'PENDING_REVIEW',
  claimVersion: fictionalClaimDetails.version,
  version: 1,
  mode: 'mock',
  providerModel: null,
  promptVersion: 'reply-draft-v3',
  policyVersion: 'devicecare-sample-v1',
  reviewedAt: null,
  createdAt: '2026-12-16T00:00:00.000Z',
  updatedAt: '2026-12-16T00:00:00.000Z',
  isOutdated: false,
};
const details = (page: Page) =>
  page.getByRole('region', { name: 'Claim details', exact: true });
const drafts = (page: Page) =>
  details(page).getByRole('region', { name: 'Customer reply drafts' });

async function openClaim(page: Page) {
  await signIn(page, '/claims');
  await page
    .getByRole('region', { name: 'Claims', exact: true })
    .getByRole('button', { name: fictionalClaimDetails.id, exact: true })
    .click();
}

for (const role of ['ADMIN', 'SUPPORT_STAFF']) {
  test(`${role} previews a generated reply from claim details and explicitly saves it`, async ({
    page,
    services,
  }) => {
    services.staff = (route) =>
      route.fulfill({ json: { ...fictionalStaff, role } });
    let saved = false;
    let saves = 0;
    let generated = 0;
    await page.route(`${endpoint}/preview`, (route) => {
      generated++;
      expect(route.request().headers().authorization).toBe(
        `Bearer ${services.session.access_token}`,
      );
      return route.fulfill({
        json: { ...draft, previewToken: 'fictional-preview-token' },
      });
    });
    await page.route(endpoint, (route) => {
      if (route.request().method() === 'GET')
        return route.fulfill({ json: saved ? [draft] : [] });
      saves++;
      expect(route.request().postDataJSON()).toEqual({
        previewToken: 'fictional-preview-token',
      });
      saved = true;
      return route.fulfill({
        status: 201,
        json: { ...draft, isOutdated: undefined },
      });
    });
    await openClaim(page);
    await drafts(page)
      .getByRole('button', { name: 'Generate reply draft', exact: true })
      .click();
    const preview = drafts(page).getByRole('article', {
      name: 'Unsaved reply draft',
      exact: true,
    });
    await expect(preview).toBeVisible();
    expect(saves).toBe(0);
    await preview
      .getByRole('button', { name: 'Save draft', exact: true })
      .click();
    await expect(preview).toHaveCount(0);
    await expect(
      drafts(page).getByRole('article', { name: draft.subject, exact: true }),
    ).toBeVisible();
    await expect(
      drafts(page).getByText('Pending review', { exact: true }),
    ).toBeVisible();
    expect(saves).toBe(1);
    expect(generated).toBe(1);
  });
}

for (const role of ['ADMIN', 'SUPPORT_STAFF']) {
  test(`the shared API fixture supplies an empty draft list for ${role}`, async ({
    page,
    services,
  }) => {
    services.staff = (route) =>
      route.fulfill({ json: { ...fictionalStaff, role } });
    await openClaim(page);
    await expect(
      drafts(page).getByText('No reply drafts saved.'),
    ).toBeVisible();
    expect(services.replyDraftListCalls.length).toBeGreaterThan(0);
    for (const call of services.replyDraftListCalls) {
      expect(call).toEqual({
        url: endpoint,
        method: 'GET',
        authorization: `Bearer ${services.session.access_token}`,
      });
    }
  });
}

for (const role of ['ADMIN', 'SUPPORT_STAFF']) {
  test(`shows saved drafts to ${role} with the active session`, async ({
    page,
    services,
  }) => {
    services.staff = (route) =>
      route.fulfill({ json: { ...fictionalStaff, role } });
    let calls = 0;
    await page.route(endpoint, (route) => {
      calls++;
      expect(route.request().method()).toBe('GET');
      expect(route.request().headers().authorization).toBe(
        `Bearer ${services.session.access_token}`,
      );
      return route.fulfill({ json: [draft] });
    });
    await openClaim(page);
    await expect(
      drafts(page).getByRole('heading', { name: draft.subject }),
    ).toBeVisible();
    await expect(
      drafts(page).getByText('Pending review', { exact: true }),
    ).toBeVisible();
    expect(calls).toBeGreaterThan(0);
  });
}

for (const role of ['STORE_STAFF', 'WAREHOUSE_STAFF']) {
  test(`does not render or fetch drafts for ${role}`, async ({
    page,
    services,
  }) => {
    services.staff = (route) =>
      route.fulfill({ json: { ...fictionalStaff, role } });
    let calls = 0;
    await page.route(endpoint, (route) => {
      calls++;
      return route.fulfill({ json: [draft] });
    });
    await openClaim(page);
    await expect(details(page)).toContainText(
      fictionalClaimDetails.purchase.device.serialNumber,
    );
    await expect(drafts(page)).toHaveCount(0);
    expect(calls).toBe(0);
  });
}

test('reloads saved drafts and freshness when refreshed claim details change version', async ({
  page,
  services,
}) => {
  services.staff = (route) =>
    route.fulfill({ json: { ...fictionalStaff, role: 'ADMIN' } });
  let outdated = false;
  await page.route(endpoint, (route) =>
    route.fulfill({ json: [{ ...draft, isOutdated: outdated }] }),
  );
  await openClaim(page);
  await expect(
    drafts(page).getByText('Pending review', { exact: true }),
  ).toBeVisible();
  outdated = true;
  services.getClaimDetails = (route) =>
    route.fulfill({
      json: {
        ...fictionalClaimDetails,
        version: fictionalClaimDetails.version + 1,
      },
    });
  await details(page).getByRole('button', { name: 'Refresh details' }).click();
  await expect(
    drafts(page).getByText('Outdated — regenerate before review'),
  ).toBeVisible();
  await expect(
    drafts(page).getByText('Pending review', { exact: true }),
  ).toHaveCount(0);
});

test('keeps claim details usable when the draft list fails', async ({
  page,
  services,
}) => {
  services.staff = (route) =>
    route.fulfill({ json: { ...fictionalStaff, role: 'ADMIN' } });
  await page.route(endpoint, (route) => route.fulfill({ status: 503 }));
  await openClaim(page);
  await expect(drafts(page).getByRole('alert')).toHaveText(
    'Unable to load reply drafts. Please try again.',
  );
  await expect(details(page)).toContainText(
    fictionalClaimDetails.purchase.device.serialNumber,
  );
  await details(page)
    .getByRole('button', { name: 'Back from claim details' })
    .click();
  await expect(details(page)).toHaveCount(0);
});

test('saves an edit from the actual claim-details screen using the current session and reloads the list', async ({
  page,
  services,
}) => {
  services.staff = (route) =>
    route.fulfill({ json: { ...fictionalStaff, role: 'ADMIN' } });
  let edited = false;
  const updated = {
    ...draft,
    subject: 'Edited from claim details',
    body: 'Your claim is awaiting assessment.',
    version: 2,
  };
  await page.route(endpoint, (route) =>
    route.fulfill({ json: [edited ? updated : draft] }),
  );
  await page.route(`${endpoint}/${draft.id}`, (route) => {
    expect(route.request().method()).toBe('PATCH');
    expect(route.request().headers().authorization).toBe(
      `Bearer ${services.session.access_token}`,
    );
    expect(route.request().postDataJSON()).toEqual({
      subject: updated.subject,
      body: updated.body,
      references: draft.references,
      expectedVersion: draft.version,
    });
    edited = true;
    const response = { ...updated };
    Reflect.deleteProperty(response, 'isOutdated');
    return route.fulfill({ json: response });
  });
  await openClaim(page);
  await drafts(page)
    .getByRole('button', { name: 'Edit draft', exact: true })
    .click();
  const editor = drafts(page).getByRole('form', { name: 'Edit reply draft' });
  await editor.getByLabel('Subject', { exact: true }).fill(updated.subject);
  await editor.getByLabel('Reply', { exact: true }).fill(updated.body);
  await editor.getByRole('button', { name: 'Save changes' }).click();
  await expect(editor).toHaveCount(0);
  await expect(
    drafts(page).getByRole('heading', { name: updated.subject }),
  ).toBeVisible();
  await expect(
    drafts(page).getByText('Pending review', { exact: true }),
  ).toBeVisible();
  await expect(
    drafts(page).getByText('Changes saved. This draft requires review.'),
  ).toBeVisible();
});

for (const role of ['ADMIN', 'SUPPORT_STAFF']) {
  test(`records human review from claim details as ${role} using the active session`, async ({
    page,
    services,
  }) => {
    services.staff = (route) =>
      route.fulfill({ json: { ...fictionalStaff, role } });
    let recorded = false;
    const reviewed = {
      ...draft,
      version: 2,
      reviewStatus: 'REVIEWED',
      reviewedById: fictionalStaff.staffId,
      reviewedAt: '2026-12-16T02:00:00.000Z',
    };
    await page.route(endpoint, (route) =>
      route.fulfill({ json: [recorded ? reviewed : draft] }),
    );
    await page.route(`${endpoint}/${draft.id}/review`, (route) => {
      expect(route.request().method()).toBe('POST');
      expect(route.request().headers().authorization).toBe(
        `Bearer ${services.session.access_token}`,
      );
      expect(route.request().postDataJSON()).toEqual({
        expectedVersion: draft.version,
      });
      recorded = true;
      const response = { ...reviewed };
      Reflect.deleteProperty(response, 'isOutdated');
      return route.fulfill({ json: response });
    });
    await openClaim(page);
    await drafts(page)
      .getByRole('checkbox', {
        name: 'I checked this saved reply against the claim record and fictional policy.',
      })
      .check();
    await drafts(page)
      .getByRole('button', { name: 'Mark as reviewed' })
      .click();
    await expect(
      drafts(page).getByText('Reviewed', { exact: true }),
    ).toBeVisible();
    await expect(
      drafts(page).getByText('Pending review', { exact: true }),
    ).toHaveCount(0);
    await expect(
      drafts(page).getByText('Reply marked as reviewed. No message was sent.'),
    ).toHaveCount(0);
  });
}

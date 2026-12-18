import type { Page } from '@playwright/test';
import {
  test,
  expect,
  signIn,
  fictionalClaimDetails,
  fictionalClaimList,
  fictionalStaff,
} from './helpers/auth-mock.js';

const claim = fictionalClaimDetails;
test('shows an unassigned claim explicitly', async ({ page }) => {
  await signIn(page, '/claims');
  await select(page);
  await expect(
    panel(page).getByText('Current assessor', { exact: true }),
  ).toBeVisible();
  await expect(
    panel(page).getByText('Not assigned', { exact: true }),
  ).toBeVisible();
});

test('shows the current assessor name as escaped text', async ({
  page,
  services,
}) => {
  const name = '<img src=x onerror=alert(1)> Fictional Assessor';
  services.getClaimDetails = (route) =>
    route.fulfill({
      json: {
        ...claim,
        assignedAssessor: { id: fictionalStaff.staffId, displayName: name },
      },
    });
  await signIn(page, '/claims');
  await select(page);
  await expect(panel(page).getByText(name, { exact: true })).toBeVisible();
  await expect(panel(page).locator('img')).toHaveCount(0);
});
function panel(page: Page) {
  return page.getByRole('region', { name: 'Claim details', exact: true });
}
function list(page: Page) {
  return page.getByRole('region', { name: 'Claims', exact: true });
}
async function select(page: Page, id = claim.id) {
  if (new URL(page.url()).pathname.startsWith('/claims/'))
    await panel(page)
      .getByRole('button', { name: 'Back from claim details' })
      .click();
  return list(page).getByRole('button', { name: id, exact: true }).click();
}
function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((complete) => {
    resolve = complete;
  });
  return { promise, resolve };
}

test('does not request details until a claim is selected', async ({
  page,
  services,
}) => {
  await signIn(page, '/claims');
  await expect(list(page).getByRole('table')).toBeVisible();
  await expect(panel(page)).toHaveCount(0);
  expect(services.claimDetailCalls).toEqual([]);
});

for (const role of [
  'STORE_STAFF',
  'SUPPORT_STAFF',
  'WAREHOUSE_STAFF',
  'ADMIN',
]) {
  test(`opens server-returned details for ${role} using the selected ID and session token`, async ({
    page,
    services,
  }) => {
    services.staff = (route) =>
      route.fulfill({ json: { ...fictionalStaff, role } });
    await signIn(page, '/claims');
    await select(page);
    await expect(panel(page).getByRole('definition')).toContainText([
      claim.id,
      'Submitted',
      claim.purchase.device.serialNumber,
      claim.purchase.device.brand,
      claim.purchase.device.modelName,
      claim.purchase.purchasedOn,
      '12',
      `${claim.purchase.store.code} — ${claim.purchase.store.name}`,
      'Warranty',
      claim.description,
    ]);
    await expect(
      panel(page).getByText('Not resolved', { exact: true }),
    ).toBeVisible();
    expect(services.claimDetailCalls.length).toBeGreaterThan(0);
    for (const call of services.claimDetailCalls) {
      expect(call).toEqual({
        url: `http://127.0.0.1:3002/api/claims/${claim.id}`,
        method: 'GET',
        authorization: `Bearer ${services.session.access_token}`,
      });
    }
  });
}

for (const key of ['Enter', 'Space']) {
  test(`supports opening a claim with the ${key} key`, async ({ page }) => {
    await signIn(page, '/claims');
    const button = list(page).getByRole('button', {
      name: claim.id,
      exact: true,
    });
    await button.focus();
    await button.press(key);
    await expect(panel(page).getByRole('definition').first()).toHaveText(
      claim.id,
    );
  });
}

test('closes the panel and can request the same claim again', async ({
  page,
  services,
}) => {
  await signIn(page, '/claims');
  await select(page);
  await expect(panel(page).getByRole('definition').first()).toHaveText(
    claim.id,
  );
  const beforeReopen = services.claimDetailCalls.length;
  await panel(page)
    .getByRole('button', { name: 'Back from claim details', exact: true })
    .click();
  await expect(panel(page)).toHaveCount(0);
  await select(page);
  await expect
    .poll(() => services.claimDetailCalls.length)
    .toBeGreaterThan(beforeReopen);
  await expect(panel(page).getByRole('definition').first()).toHaveText(
    claim.id,
  );
});

test('shows loading, disables refresh, and keeps Close enabled while fetching', async ({
  page,
  services,
}) => {
  const gate = deferred();
  services.getClaimDetails = async (route) => {
    await gate.promise;
    await route.fulfill({ json: claim });
  };
  try {
    await signIn(page, '/claims');
    await select(page);
    await expect(panel(page).getByRole('status')).toHaveText(
      'Loading claim details…',
    );
    await expect(
      panel(page).getByRole('button', { name: 'Refresh details' }),
    ).toBeDisabled();
    await expect(
      panel(page).getByRole('button', { name: 'Back from claim details' }),
    ).toBeEnabled();
    await expect(panel(page).getByRole('definition')).toHaveCount(0);
  } finally {
    gate.resolve();
  }
  await expect(panel(page).getByRole('definition').first()).toHaveText(
    claim.id,
  );
});

for (const [status, message] of [
  [400, 'The claim ID is invalid.'],
  [
    401,
    'Your session could not be verified. Please sign out and sign in again.',
  ],
  [403, 'You do not have permission to view this claim.'],
  [404, 'No claim was found in your permitted scope.'],
  [500, 'Unable to load claim details. Please try again.'],
  [503, 'Unable to load claim details. Please try again.'],
] as const) {
  test(`shows the ${status} message with refresh and close available`, async ({
    page,
    services,
  }) => {
    services.getClaimDetails = (route) => route.fulfill({ status });
    await signIn(page, '/claims');
    await select(page);
    await expect(panel(page).getByRole('alert')).toHaveText(message);
    await expect(panel(page).getByRole('definition')).toHaveCount(0);
    await expect(
      panel(page).getByRole('button', { name: 'Refresh details' }),
    ).toBeEnabled();
    await panel(page)
      .getByRole('button', { name: 'Back from claim details' })
      .click();
    await expect(panel(page)).toHaveCount(0);
  });
}

for (const failure of ['network', 'invalid JSON', 'malformed response']) {
  test(`handles ${failure} without displaying claim fields`, async ({
    page,
    services,
  }) => {
    services.getClaimDetails = (route) => {
      if (failure === 'network') return route.abort('failed');
      if (failure === 'invalid JSON')
        return route.fulfill({ contentType: 'application/json', body: '{' });
      return route.fulfill({ json: { ...claim, type: undefined } });
    };
    await signIn(page, '/claims');
    await select(page);
    await expect(panel(page).getByRole('alert')).toHaveText(
      'Unable to load claim details. Please try again.',
    );
    await expect(panel(page).getByRole('definition')).toHaveCount(0);
  });
}

test('refresh retries the selected claim after a transient failure', async ({
  page,
  services,
}) => {
  services.getClaimDetails = (route) => route.fulfill({ status: 500 });
  await signIn(page, '/claims');
  await select(page);
  await expect(panel(page).getByRole('alert')).toBeVisible();
  const beforeRefresh = services.claimDetailCalls.length;
  services.getClaimDetails = (route) => route.fulfill({ json: claim });
  await panel(page).getByRole('button', { name: 'Refresh details' }).click();
  await expect(panel(page).getByRole('definition').first()).toHaveText(
    claim.id,
  );
  await expect(panel(page).getByRole('alert')).toHaveCount(0);
  expect(services.claimDetailCalls).toHaveLength(beforeRefresh + 1);
  expect(services.claimDetailCalls.at(-1)!.url).toBe(
    services.claimDetailCalls[0].url,
  );
});

test('refresh clears visible details when access is no longer available', async ({
  page,
  services,
}) => {
  await signIn(page, '/claims');
  await select(page);
  await expect(panel(page).getByRole('definition').first()).toHaveText(
    claim.id,
  );
  services.getClaimDetails = (route) => route.fulfill({ status: 404 });
  await panel(page).getByRole('button', { name: 'Refresh details' }).click();
  await expect(panel(page).getByRole('alert')).toHaveText(
    'No claim was found in your permitted scope.',
  );
  await expect(panel(page).getByRole('definition')).toHaveCount(0);
});

test('discards a delayed previous claim response after selecting another claim', async ({
  page,
  services,
}) => {
  const secondId = '88888888-8888-4888-8888-888888888888';
  services.getClaims = (route) =>
    route.fulfill({
      json: {
        ...fictionalClaimList,
        total: 2,
        items: [
          fictionalClaimList.items[0],
          { ...fictionalClaimList.items[0], id: secondId },
        ],
      },
    });
  const gate = deferred();
  let completed = 0;
  services.getClaimDetails = async (route) => {
    if (new URL(route.request().url()).pathname.endsWith(claim.id)) {
      await gate.promise;
      await route.fulfill({ json: claim });
      completed++;
    } else
      await route.fulfill({
        json: { ...claim, id: secondId, description: 'Second fictional claim' },
      });
  };
  try {
    await signIn(page, '/claims');
    await select(page);
    await expect(panel(page).getByRole('status')).toHaveText(
      'Loading claim details…',
    );
    await expect
      .poll(() => services.claimDetailCalls.length)
      .toBeGreaterThan(0);
    await select(page, secondId);
    await expect(panel(page).getByRole('definition').first()).toHaveText(
      secondId,
    );
  } finally {
    gate.resolve();
  }
  await expect.poll(() => completed).toBeGreaterThan(0);
  await expect(panel(page).getByRole('definition').first()).toHaveText(
    secondId,
  );
  await expect(
    panel(page).getByText('Second fictional claim', { exact: true }),
  ).toBeVisible();
});

for (const action of ['close', 'sign out']) {
  test(`late detail results cannot restore the panel after ${action}`, async ({
    page,
    services,
  }) => {
    const gate = deferred();
    let completed = 0;
    services.getClaimDetails = async (route) => {
      await gate.promise;
      await route.fulfill({ json: claim });
      completed++;
    };
    try {
      await signIn(page, '/claims');
      await select(page);
      await expect(panel(page).getByRole('status')).toHaveText(
        'Loading claim details…',
      );
      await expect
        .poll(() => services.claimDetailCalls.length)
        .toBeGreaterThan(0);
      if (action === 'close')
        await panel(page)
          .getByRole('button', { name: 'Back from claim details' })
          .click();
      else
        await page
          .getByRole('button', { name: 'Sign out', exact: true })
          .click();
      await expect(panel(page)).toHaveCount(0);
    } finally {
      gate.resolve();
    }
    await expect.poll(() => completed).toBeGreaterThan(0);
    await expect(panel(page)).toHaveCount(0);
  });
}

test('renders descriptions as text and preserves line breaks rather than interpreting HTML', async ({
  page,
  services,
}) => {
  const description =
    '<img src="x" onerror="alert(1)">\nFictional customer note';
  services.getClaimDetails = (route) =>
    route.fulfill({ json: { ...claim, description } });
  await signIn(page, '/claims');
  await select(page);
  const note = panel(page)
    .getByRole('region', { name: 'Claim information', exact: true })
    .getByText('Description', { exact: true })
    .locator('..')
    .getByRole('definition');
  await expect(note).toHaveText(description);
  await expect(note).toHaveCSS('white-space', 'pre-wrap');
  await expect(panel(page).locator('img')).toHaveCount(0);
});

test.describe('Detail dates in local time', () => {
  test.use({ timezoneId: 'America/Los_Angeles', locale: 'en-GB' });
  test('keeps the purchase calendar date and formats audit instants for the browser timezone', async ({
    page,
    services,
  }) => {
    const resolvedAt = '2026-12-04T04:34:56.123Z';
    services.getClaimDetails = (route) =>
      route.fulfill({
        json: {
          ...claim,
          status: 'RESOLVED',
          version: 5,
          resolvedAt,
          purchase: { ...claim.purchase, purchasedOn: '2024-02-29' },
        },
      });
    await signIn(page, '/claims');
    await select(page);
    await expect(
      panel(page)
        .getByText('Purchase date', { exact: true })
        .locator('..')
        .getByRole('definition'),
    ).toHaveText('2024-02-29');
    await expect(
      panel(page)
        .getByText('Status', { exact: true })
        .locator('..')
        .getByRole('definition'),
    ).toHaveText('Resolved');
    await expect(
      panel(page).getByText('Not resolved', { exact: true }),
    ).toHaveCount(0);
    const times = panel(page)
      .locator('dt')
      .filter({ hasText: /^(Submitted|Last updated|Resolved)$/ })
      .locator('..')
      .locator('time');
    await expect(times).toHaveCount(3);
    await expect(times.first()).toHaveAttribute('datetime', claim.createdAt);
    await expect(times.first()).toContainText('20:00:00');
    await expect(times.last()).toHaveAttribute('datetime', resolvedAt);
    await expect(times.last()).toContainText('20:34:56');
  });
});

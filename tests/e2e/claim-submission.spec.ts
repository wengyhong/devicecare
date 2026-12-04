import type { Page } from '@playwright/test';
import {
  test,
  expect,
  signIn,
  fictionalCreatedClaim,
  fictionalRegisteredDevice,
  fictionalClaimList,
} from './helpers/auth-mock.js';

const description = ' Fictional device does not power on. ';
const uncertain =
  'Unable to confirm claim submission. Check whether it was saved before trying again.';
function form(page: Page) {
  return page.getByRole('form', { name: 'Submit claim', exact: true });
}
function lookup(page: Page) {
  return page.getByRole('form', { name: 'Find device', exact: true });
}
async function findDevice(page: Page, serial = 'DEMO-123') {
  await lookup(page).getByLabel('Serial number').fill(serial);
  await lookup(page)
    .getByRole('button', { name: 'Find device', exact: true })
    .click();
}
async function submit(page: Page) {
  await form(page).getByLabel('Description').fill(description);
  await form(page)
    .getByRole('button', { name: 'Submit claim', exact: true })
    .click();
}

test('shows a separate claim form only after a successful lookup', async ({
  page,
  services,
}) => {
  await signIn(page);
  await expect(lookup(page)).toBeVisible();
  await expect(form(page)).toHaveCount(0);
  await findDevice(page);
  await expect(form(page)).toBeVisible();
  await expect(form(page).getByLabel('Claim type')).toHaveValue('WARRANTY');
  await expect(form(page).getByLabel('Description')).toHaveAttribute(
    'maxlength',
    '2000',
  );
  expect(
    await form(page).evaluate(
      (element) => element.parentElement?.closest('form') === null,
    ),
  ).toBe(true);
  expect(services.claimCalls).toEqual([]);
});

for (const type of ['RETURN', 'WARRANTY']) {
  test(`submits ${type} for the found purchase and prevents repeat submission after success`, async ({
    page,
    services,
  }) => {
    services.createClaim = (route) =>
      route.fulfill({ status: 201, json: { ...fictionalCreatedClaim, type } });
    await signIn(page);
    await findDevice(page);
    await form(page).getByLabel('Claim type').selectOption(type);
    await submit(page);
    await expect(form(page).getByRole('status')).toHaveText(
      `Claim ${fictionalCreatedClaim.id} submitted successfully. Status: Submitted.`,
    );
    expect(services.claimCalls).toHaveLength(1);
    expect(services.claimCalls[0].body).toEqual({
      purchaseRecordId: fictionalRegisteredDevice.purchase.id,
      type,
      description,
    });
    expect(services.claimCalls[0].authorization).toBe(
      `Bearer ${services.session.access_token}`,
    );
    await expect(form(page).getByLabel('Claim type')).toBeDisabled();
    await expect(form(page).getByLabel('Description')).toBeDisabled();
    await expect(
      form(page).getByRole('button', { name: 'Submit claim', exact: true }),
    ).toBeDisabled();
    await form(page).dispatchEvent('submit');
    expect(services.claimCalls).toHaveLength(1);
  });
}

test('required description prevents an empty submission', async ({
  page,
  services,
}) => {
  await signIn(page);
  await findDevice(page);
  await form(page)
    .getByRole('button', { name: 'Submit claim', exact: true })
    .click();
  expect(services.claimCalls).toEqual([]);
});

test('disables controls and ignores duplicate submit events while pending', async ({
  page,
  services,
}) => {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  services.createClaim = async (route) => {
    await gate;
    await route.fulfill({ status: 201, json: fictionalCreatedClaim });
  };
  try {
    await signIn(page);
    await findDevice(page);
    await submit(page);
    await expect(form(page)).toHaveAttribute('aria-busy', 'true');
    await expect(form(page).getByLabel('Claim type')).toBeDisabled();
    await expect(form(page).getByLabel('Description')).toBeDisabled();
    await expect(
      form(page).getByRole('button', { name: 'Submitting…' }),
    ).toBeDisabled();
    await form(page).dispatchEvent('submit');
    expect(services.claimCalls).toHaveLength(1);
  } finally {
    release();
  }
  await expect(form(page).getByRole('status')).toBeVisible();
  await expect(form(page)).toHaveAttribute('aria-busy', 'false');
});

for (const [status, message] of [
  [400, 'Check the claim type and description and try again.'],
  [
    401,
    'Your session could not be verified. Please sign out and sign in again.',
  ],
  [403, 'You do not have permission to submit claims for this purchase.'],
  [
    404,
    'The purchase could not be found in your permitted stores. Look up the device again.',
  ],
  [
    422,
    'This purchase is not eligible for the selected claim type under the fictional sample policy.',
  ],
  [500, uncertain],
  [503, uncertain],
] as const) {
  test(`shows the message for ${status} and preserves entered values without retrying`, async ({
    page,
    services,
  }) => {
    services.createClaim = (route) => route.fulfill({ status });
    await signIn(page);
    await expect(
      page
        .getByRole('region', { name: 'Claims', exact: true })
        .getByRole('table'),
    ).toBeVisible();
    const initialListCalls = services.claimListCalls.length;
    await findDevice(page);
    await submit(page);
    await expect(form(page).getByRole('alert')).toHaveText(message);
    await expect(form(page).getByLabel('Description')).toHaveValue(description);
    await expect(form(page).getByLabel('Claim type')).toHaveValue('WARRANTY');
    await expect(
      form(page).getByRole('button', { name: 'Submit claim', exact: true }),
    ).toBeEnabled();
    await expect(form(page).getByRole('status')).toHaveCount(0);
    expect(services.claimCalls).toHaveLength(1);
    expect(services.claimListCalls).toHaveLength(initialListCalls);
  });
}

for (const failure of ['network', 'invalid JSON', 'invalid response']) {
  test(`reports an uncertain outcome for ${failure} without retrying`, async ({
    page,
    services,
  }) => {
    services.createClaim = (route) => {
      if (failure === 'network') return route.abort('failed');
      if (failure === 'invalid JSON')
        return route.fulfill({
          status: 201,
          contentType: 'application/json',
          body: '{',
        });
      return route.fulfill({
        status: 201,
        json: { ...fictionalCreatedClaim, version: 2 },
      });
    };
    await signIn(page);
    await expect(
      page
        .getByRole('region', { name: 'Claims', exact: true })
        .getByRole('table'),
    ).toBeVisible();
    const initialListCalls = services.claimListCalls.length;
    await findDevice(page);
    await submit(page);
    await expect(form(page).getByRole('alert')).toHaveText(uncertain);
    await expect(form(page).getByLabel('Description')).toHaveValue(description);
    await expect(
      form(page).getByRole('button', { name: 'Submit claim', exact: true }),
    ).toBeEnabled();
    expect(services.claimCalls).toHaveLength(1);
    expect(services.claimListCalls).toHaveLength(initialListCalls);
  });
}

test('clears an earlier validation error after an explicit successful retry', async ({
  page,
  services,
}) => {
  services.createClaim = (route) => route.fulfill({ status: 400 });
  await signIn(page);
  await findDevice(page);
  await submit(page);
  await expect(form(page).getByRole('alert')).toBeVisible();
  services.createClaim = (route) =>
    route.fulfill({ status: 201, json: fictionalCreatedClaim });
  await form(page)
    .getByRole('button', { name: 'Submit claim', exact: true })
    .click();
  await expect(form(page).getByRole('status')).toBeVisible();
  await expect(form(page).getByRole('alert')).toHaveCount(0);
  expect(services.claimCalls).toHaveLength(2);
});

test('refreshes the list exactly once after confirmed creation, and manual refresh still works', async ({
  page,
  services,
}) => {
  const claimsPanel = page.getByRole('region', { name: 'Claims', exact: true });
  let created = false;
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  services.getClaims = (route) =>
    route.fulfill({
      json: {
        ...fictionalClaimList,
        items: created ? fictionalClaimList.items : [],
        total: created ? 1 : 0,
      },
    });
  services.createClaim = async (route) => {
    await gate;
    created = true;
    await route.fulfill({ status: 201, json: fictionalCreatedClaim });
  };
  let initialCalls = 0;
  try {
    await signIn(page);
    await expect(
      claimsPanel.getByText('No claims found.', { exact: true }),
    ).toBeVisible();
    initialCalls = services.claimListCalls.length;
    await findDevice(page);
    await submit(page);
    await expect(form(page)).toHaveAttribute('aria-busy', 'true');
    expect(services.claimListCalls).toHaveLength(initialCalls);
  } finally {
    release();
  }
  await expect(form(page).getByRole('status')).toBeVisible();
  await expect(
    claimsPanel.getByRole('cell', {
      name: fictionalCreatedClaim.id,
      exact: true,
    }),
  ).toBeVisible();
  expect(services.claimListCalls).toHaveLength(initialCalls + 1);
  await form(page).dispatchEvent('submit');
  expect(services.claimCalls).toHaveLength(1);
  expect(services.claimListCalls).toHaveLength(initialCalls + 1);
  await claimsPanel
    .getByRole('button', { name: 'Refresh claims', exact: true })
    .click();
  await expect(claimsPanel.getByRole('table')).toBeVisible();
  expect(services.claimListCalls).toHaveLength(initialCalls + 2);
});

test('automatic refresh preserves the selected page and status filter', async ({
  page,
  services,
}) => {
  const claimsPanel = page.getByRole('region', { name: 'Claims', exact: true });
  let created = false;
  services.getClaims = (route) => {
    const url = new URL(route.request().url());
    return route.fulfill({
      json: {
        ...fictionalClaimList,
        page: Number(url.searchParams.get('page')),
        total: created ? 41 : 40,
      },
    });
  };
  services.createClaim = async (route) => {
    created = true;
    await route.fulfill({ status: 201, json: fictionalCreatedClaim });
  };
  await signIn(page);
  await expect(claimsPanel.getByRole('table')).toBeVisible();
  await claimsPanel.getByLabel('Claim status').selectOption('SUBMITTED');
  await expect(claimsPanel.getByRole('table')).toBeVisible();
  await claimsPanel.getByRole('button', { name: 'Next', exact: true }).click();
  await expect(
    claimsPanel.getByText('Page 2 · 40 matching claims', { exact: true }),
  ).toBeVisible();
  const initialCalls = services.claimListCalls.length;
  await findDevice(page);
  await submit(page);
  await expect(
    claimsPanel.getByText('Page 2 · 41 matching claims', { exact: true }),
  ).toBeVisible();
  expect(services.claimListCalls).toHaveLength(initialCalls + 1);
  const url = new URL(services.claimListCalls.at(-1)!.url);
  expect([...url.searchParams.entries()]).toEqual([
    ['page', '2'],
    ['pageSize', '20'],
    ['status', 'SUBMITTED'],
  ]);
  await expect(claimsPanel.getByLabel('Claim status')).toHaveValue('SUBMITTED');
});

test('a failed automatic list refresh does not misreport the saved claim as failed', async ({
  page,
  services,
}) => {
  const claimsPanel = page.getByRole('region', { name: 'Claims', exact: true });
  let created = false;
  services.getClaims = (route) =>
    created
      ? route.fulfill({ status: 500 })
      : route.fulfill({ json: fictionalClaimList });
  services.createClaim = async (route) => {
    created = true;
    await route.fulfill({ status: 201, json: fictionalCreatedClaim });
  };
  await signIn(page);
  await expect(claimsPanel.getByRole('table')).toBeVisible();
  await findDevice(page);
  await submit(page);
  await expect(form(page).getByRole('status')).toContainText(
    'submitted successfully',
  );
  await expect(form(page).getByRole('alert')).toHaveCount(0);
  await expect(
    form(page).getByRole('button', { name: 'Submit claim', exact: true }),
  ).toBeDisabled();
  await expect(claimsPanel.getByRole('alert')).toHaveText(
    'Unable to load claims. Please try again.',
  );
  expect(services.claimCalls).toHaveLength(1);
});

test('removes the previous claim form on a failed lookup', async ({
  page,
  services,
}) => {
  await signIn(page);
  await findDevice(page);
  await form(page).getByLabel('Description').fill('Unsaved fictional draft');
  services.lookupDevice = (route) => route.fulfill({ status: 404 });
  await findDevice(page, 'MISSING-123');
  await expect(lookup(page).getByRole('alert')).toBeVisible();
  await expect(form(page)).toHaveCount(0);
  expect(services.claimCalls).toEqual([]);
});

test('resets the draft and submits the new purchase ID after another device lookup', async ({
  page,
  services,
}) => {
  await signIn(page);
  await findDevice(page);
  await form(page).getByLabel('Description').fill('Old fictional draft');
  await form(page).getByLabel('Claim type').selectOption('RETURN');
  const purchaseRecordId = '88888888-8888-4888-8888-888888888888';
  services.lookupDevice = (route) =>
    route.fulfill({
      json: {
        ...fictionalRegisteredDevice,
        serialNumber: 'OTHER-456',
        purchase: {
          ...fictionalRegisteredDevice.purchase,
          id: purchaseRecordId,
        },
      },
    });
  services.createClaim = (route) =>
    route.fulfill({
      status: 201,
      json: { ...fictionalCreatedClaim, purchaseRecordId },
    });
  await findDevice(page, 'OTHER-456');
  await expect(lookup(page).getByRole('status')).toHaveText(
    'Device OTHER-456 found.',
  );
  await expect(form(page).getByLabel('Description')).toHaveValue('');
  await expect(form(page).getByLabel('Claim type')).toHaveValue('WARRANTY');
  await submit(page);
  await expect(form(page).getByRole('status')).toBeVisible();
  expect(services.claimCalls[0].body).toEqual({
    purchaseRecordId,
    type: 'WARRANTY',
    description,
  });
});

test('a response arriving after sign-out cannot restore the submitted claim UI', async ({
  page,
  services,
}) => {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  services.createClaim = async (route) => {
    await gate;
    await route.fulfill({ status: 201, json: fictionalCreatedClaim });
  };
  let response: ReturnType<Page['waitForResponse']> | undefined;
  try {
    await signIn(page);
    await findDevice(page);
    await submit(page);
    await expect.poll(() => services.claimCalls.length).toBe(1);
    response = page.waitForResponse(
      (result) => new URL(result.url()).pathname === '/api/claims',
    );
    await page.getByRole('button', { name: 'Sign out', exact: true }).click();
    await expect(page.getByLabel('Email', { exact: true })).toBeVisible();
    await expect(form(page)).toHaveCount(0);
  } finally {
    release();
  }
  await response;
  await expect(form(page)).toHaveCount(0);
});

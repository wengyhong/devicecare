import type { Page } from '@playwright/test';
import {
  authPanel,
  expect,
  fictionalRegisteredDevice,
  fictionalRegistrationStores,
  fictionalStaff,
  signIn,
  test,
} from './helpers/auth-mock';

const values = {
  storeId: fictionalRegistrationStores[0].id,
  serialNumber: ' demo-123 ',
  brand: ' Fictional Devices ',
  modelName: ' Demo Phone ',
  purchasedOn: '2026-12-02',
  warrantyMonths: 24,
};
const uncertainMessage =
  'Unable to confirm device registration. Check whether it was saved before trying again.';

function panel(page: Page) {
  return page.getByRole('region', { name: 'Device registration', exact: true });
}

async function fillForm(page: Page, overrides: Partial<typeof values> = {}) {
  const input = { ...values, ...overrides };
  const form = panel(page);
  await form.getByLabel('Store', { exact: true }).selectOption(input.storeId);
  await form
    .getByLabel('Serial number', { exact: true })
    .fill(input.serialNumber);
  await form.getByLabel('Brand', { exact: true }).fill(input.brand);
  await form.getByLabel('Model', { exact: true }).fill(input.modelName);
  await form
    .getByLabel('Purchase date', { exact: true })
    .fill(input.purchasedOn);
  await form
    .getByLabel('Warranty months', { exact: true })
    .fill(String(input.warrantyMonths));
}

async function submit(page: Page) {
  await panel(page)
    .getByRole('button', { name: 'Register device', exact: true })
    .click();
}

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((complete) => {
    resolve = complete;
  });
  return { promise, resolve };
}

test('hides registration when signed out without requesting stores', async ({
  page,
  services,
}) => {
  await page.goto('/');
  await expect(page.getByLabel('Email', { exact: true })).toBeVisible();
  await expect(panel(page)).toHaveCount(0);
  expect(services.registrationStoreTokens).toHaveLength(0);
  expect(services.registrationCalls).toHaveLength(0);
});

for (const role of ['WAREHOUSE_STAFF', 'SUPPORT_STAFF']) {
  test(`hides registration for ${role} without requesting stores`, async ({
    page,
    services,
  }) => {
    services.staff = (route) =>
      route.fulfill({ json: { ...fictionalStaff, role } });
    await signIn(page, '/devices');
    await expect(authPanel(page)).toContainText(`Role: ${role}`);
    await expect(panel(page)).toHaveCount(0);
    expect(services.registrationStoreTokens).toHaveLength(0);
  });
}

test('loads named store choices for store staff using the access token', async ({
  page,
  services,
}) => {
  await signIn(page, '/devices');
  const select = panel(page).getByLabel('Store', { exact: true });
  await expect(select).toBeVisible();
  await expect(select).toHaveValue('');
  await expect(select.getByRole('option')).toHaveText([
    'Select a store',
    'KL001 — Fictional Central Store',
  ]);
  await expect(
    panel(page).getByLabel('Warranty months', { exact: true }),
  ).toHaveValue('12');
  expect(services.registrationStoreTokens.length).toBeGreaterThan(0);
  expect(
    services.registrationStoreTokens.every(
      (token) => token === `Bearer ${services.session.access_token}`,
    ),
  ).toBe(true);
});

test('shows the returned store choices for Admin without store assignments', async ({
  page,
  services,
}) => {
  const other = {
    id: '88888888-8888-4888-8888-888888888888',
    code: 'PG001',
    name: 'Fictional North Store',
  };
  services.staff = (route) =>
    route.fulfill({ json: { ...fictionalStaff, role: 'ADMIN', storeIds: [] } });
  services.registrationStores = (route) =>
    route.fulfill({ json: [...fictionalRegistrationStores, other] });
  await signIn(page, '/devices');
  await expect(
    panel(page).getByLabel('Store', { exact: true }).getByRole('option'),
  ).toHaveText([
    'Select a store',
    'KL001 — Fictional Central Store',
    'PG001 — Fictional North Store',
  ]);
});

test('shows loading without a form until stores arrive', async ({
  page,
  services,
}) => {
  const gate = deferred();
  services.registrationStores = async (route) => {
    await gate.promise;
    await route.fulfill({ json: fictionalRegistrationStores });
  };
  try {
    await signIn(page, '/devices');
    await expect(panel(page).getByRole('status')).toHaveText(
      'Loading available stores…',
    );
    await expect(panel(page).getByRole('form')).toHaveCount(0);
  } finally {
    gate.resolve();
  }
  await expect(panel(page).getByLabel('Store', { exact: true })).toBeVisible();
});

test('shows an empty-store message instead of an unusable form', async ({
  page,
  services,
}) => {
  services.registrationStores = (route) => route.fulfill({ json: [] });
  await signIn(page, '/devices');
  await expect(panel(page).getByRole('status')).toHaveText(
    'No stores are available for registration. Contact an administrator.',
  );
  await expect(panel(page).getByRole('form')).toHaveCount(0);
});

for (const scenario of [
  {
    status: 401,
    message:
      'Your session could not be verified. Please sign out and sign in again.',
  },
  { status: 403, message: 'You do not have permission to register devices.' },
  {
    status: 503,
    message: 'Unable to load registration stores. Please try again.',
  },
]) {
  test(`handles store lookup status ${scenario.status} without showing the form`, async ({
    page,
    services,
  }) => {
    services.registrationStores = (route) =>
      route.fulfill({
        status: scenario.status,
        json: { message: 'Private backend details' },
      });
    await signIn(page, '/devices');
    await expect(panel(page).getByRole('alert')).toHaveText(scenario.message);
    await expect(panel(page).getByRole('form')).toHaveCount(0);
    await expect(
      page.getByRole('button', { name: 'Sign out', exact: true }),
    ).toBeEnabled();
  });
}

test('handles an unreachable store lookup without showing the form', async ({
  page,
  services,
}) => {
  services.registrationStores = (route) => route.abort();
  await signIn(page, '/devices');
  await expect(panel(page).getByRole('alert')).toHaveText(
    'Unable to load registration stores. Please try again.',
  );
  await expect(panel(page).getByRole('form')).toHaveCount(0);
});

for (const scenario of [
  { name: 'non-array result', body: { stores: fictionalRegistrationStores } },
  {
    name: 'invalid store UUID',
    body: [{ ...fictionalRegistrationStores[0], id: 'invalid' }],
  },
  {
    name: 'oversized store code',
    body: [{ ...fictionalRegistrationStores[0], code: 'A'.repeat(21) }],
  },
  {
    name: 'empty store name',
    body: [{ ...fictionalRegistrationStores[0], name: '' }],
  },
]) {
  test(`rejects store lookup with ${scenario.name}`, async ({
    page,
    services,
  }) => {
    services.registrationStores = (route) =>
      route.fulfill({ json: scenario.body });
    await signIn(page, '/devices');
    await expect(panel(page).getByRole('alert')).toHaveText(
      'Unable to load registration stores. Please try again.',
    );
    await expect(panel(page).getByRole('form')).toHaveCount(0);
  });
}

test('handles invalid JSON from store lookup', async ({ page, services }) => {
  services.registrationStores = (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: '{invalid',
    });
  await signIn(page, '/devices');
  await expect(panel(page).getByRole('alert')).toHaveText(
    'Unable to load registration stores. Please try again.',
  );
});

test('submits JSON once and displays the validated returned serial, clearing device fields', async ({
  page,
  services,
}) => {
  await signIn(page, '/devices');
  await fillForm(page);
  await submit(page);
  await expect(panel(page).getByRole('status')).toHaveText(
    'Device DEMO-123 registered successfully.',
  );
  expect(services.registrationCalls).toEqual([
    {
      body: values,
      authorization: `Bearer ${services.session.access_token}`,
      contentType: 'application/json',
    },
  ]);
  for (const label of ['Serial number', 'Brand', 'Model', 'Purchase date']) {
    await expect(panel(page).getByLabel(label, { exact: true })).toHaveValue(
      '',
    );
  }
  await expect(panel(page).getByLabel('Store', { exact: true })).toHaveValue(
    values.storeId,
  );
  await expect(
    panel(page).getByLabel('Warranty months', { exact: true }),
  ).toHaveValue('24');
  await expect(
    panel(page).getByRole('button', { name: 'Register device', exact: true }),
  ).toBeEnabled();
});

for (const scenario of [
  { name: 'missing serial', label: 'Serial number', value: '' },
  { name: 'zero warranty', label: 'Warranty months', value: '0' },
  { name: 'fractional warranty', label: 'Warranty months', value: '1.5' },
]) {
  test(`native form validation blocks ${scenario.name}`, async ({
    page,
    services,
  }) => {
    await signIn(page, '/devices');
    await fillForm(page);
    const field = panel(page).getByLabel(scenario.label, { exact: true });
    await field.fill(scenario.value);
    await submit(page);
    expect(
      await field.evaluate(
        (element: HTMLInputElement) => element.validity.valid,
      ),
    ).toBe(false);
    expect(services.registrationCalls).toHaveLength(0);
  });
}

test('rejects a selected UUID outside the loaded choices before POSTing', async ({
  page,
  services,
}) => {
  await signIn(page, '/devices');
  await fillForm(page);
  const unknownStoreId = '99999999-9999-4999-8999-999999999999';
  const select = panel(page).getByLabel('Store', { exact: true });
  await select.evaluate((element: HTMLSelectElement, id) => {
    element.add(new Option('Fictional unlisted store', id));
  }, unknownStoreId);
  await select.selectOption(unknownStoreId);
  await submit(page);
  await expect(panel(page).getByRole('alert')).toHaveText(
    'Select an available store.',
  );
  expect(services.registrationCalls).toHaveLength(0);
});

test('disables controls while pending and ignores a duplicate submit event', async ({
  page,
  services,
}) => {
  const gate = deferred();
  const normalResponse = services.registerDevice;
  services.registerDevice = async (route) => {
    await gate.promise;
    await normalResponse(route);
  };
  try {
    await signIn(page, '/devices');
    await fillForm(page);
    await submit(page);
    await expect(
      panel(page).getByRole('button', { name: 'Registering…', exact: true }),
    ).toBeDisabled();
    for (const control of await panel(page)
      .locator('input, select, button')
      .all()) {
      await expect(control).toBeDisabled();
    }
    await expect.poll(() => services.registrationCalls.length).toBe(1);
    await panel(page)
      .getByRole('form', { name: 'Register device', exact: true })
      .dispatchEvent('submit');
    expect(services.registrationCalls).toHaveLength(1);
  } finally {
    gate.resolve();
  }
  await expect(panel(page).getByRole('status')).toHaveText(
    'Device DEMO-123 registered successfully.',
  );
});

for (const scenario of [
  { status: 400, message: 'Check the registration fields and try again.' },
  {
    status: 401,
    message:
      'Your session could not be verified. Please sign out and sign in again.',
  },
  {
    status: 403,
    message: 'You do not have permission to register devices for this store.',
  },
  {
    status: 404,
    message:
      'The selected store is no longer available. Refresh the page and choose an available store.',
  },
  {
    status: 409,
    message:
      'Registration conflicts with an existing record. Check the serial number.',
  },
  { status: 500, message: uncertainMessage },
  { status: 503, message: uncertainMessage },
]) {
  test(`handles registration status ${scenario.status}, preserving entered values without automatic retry`, async ({
    page,
    services,
  }) => {
    services.registerDevice = (route) =>
      route.fulfill({
        status: scenario.status,
        json: { message: 'Private backend details' },
      });
    await signIn(page, '/devices');
    await fillForm(page);
    await submit(page);
    await expect(panel(page).getByRole('alert')).toHaveText(scenario.message);
    await expect(panel(page).getByRole('status')).toHaveCount(0);
    await expect(
      panel(page).getByLabel('Serial number', { exact: true }),
    ).toHaveValue(values.serialNumber);
    await expect(
      panel(page).getByLabel('Purchase date', { exact: true }),
    ).toHaveValue(values.purchasedOn);
    await expect(
      panel(page).getByRole('button', { name: 'Register device', exact: true }),
    ).toBeEnabled();
    expect(services.registrationCalls).toHaveLength(1);
  });
}

test('reports an uncertain outcome after a registration network failure without retrying', async ({
  page,
  services,
}) => {
  services.registerDevice = (route) => route.abort();
  await signIn(page, '/devices');
  await fillForm(page);
  await submit(page);
  await expect(panel(page).getByRole('alert')).toHaveText(uncertainMessage);
  await expect(panel(page).getByRole('status')).toHaveCount(0);
  await expect(
    panel(page).getByRole('button', { name: 'Register device', exact: true }),
  ).toBeEnabled();
  expect(services.registrationCalls).toHaveLength(1);
});

for (const scenario of [
  {
    name: 'invalid device UUID',
    body: { ...fictionalRegisteredDevice, id: 'invalid' },
  },
  {
    name: 'noncanonical serial',
    body: { ...fictionalRegisteredDevice, serialNumber: 'demo-123' },
  },
  {
    name: 'timestamp instead of date',
    body: {
      ...fictionalRegisteredDevice,
      purchase: {
        ...fictionalRegisteredDevice.purchase,
        purchasedOn: '2026-12-02T00:00:00Z',
      },
    },
  },
]) {
  test(`rejects malformed 201 response with ${scenario.name}`, async ({
    page,
    services,
  }) => {
    services.registerDevice = (route) =>
      route.fulfill({ status: 201, json: scenario.body });
    await signIn(page, '/devices');
    await fillForm(page);
    await submit(page);
    await expect(panel(page).getByRole('alert')).toHaveText(uncertainMessage);
    await expect(panel(page).getByRole('status')).toHaveCount(0);
    await expect(
      panel(page).getByLabel('Serial number', { exact: true }),
    ).toHaveValue(values.serialNumber);
  });
}

test('rejects invalid JSON in a 201 registration response', async ({
  page,
  services,
}) => {
  services.registerDevice = (route) =>
    route.fulfill({
      status: 201,
      contentType: 'application/json',
      body: '{invalid',
    });
  await signIn(page, '/devices');
  await fillForm(page);
  await submit(page);
  await expect(panel(page).getByRole('alert')).toHaveText(uncertainMessage);
  await expect(panel(page).getByRole('status')).toHaveCount(0);
});

test('clears an old error when the user explicitly submits again and succeeds', async ({
  page,
  services,
}) => {
  const normalResponse = services.registerDevice;
  services.registerDevice = (route) => route.fulfill({ status: 400, json: {} });
  await signIn(page, '/devices');
  await fillForm(page);
  await submit(page);
  await expect(panel(page).getByRole('alert')).toHaveText(
    'Check the registration fields and try again.',
  );
  services.registerDevice = normalResponse;
  await submit(page);
  await expect(panel(page).getByRole('status')).toHaveText(
    'Device DEMO-123 registered successfully.',
  );
  await expect(panel(page).getByRole('alert')).toHaveCount(0);
  expect(services.registrationCalls).toHaveLength(2);
});

test('clears previous success when a subsequent registration fails', async ({
  page,
  services,
}) => {
  await signIn(page, '/devices');
  await fillForm(page);
  await submit(page);
  await expect(panel(page).getByRole('status')).toHaveText(
    'Device DEMO-123 registered successfully.',
  );
  services.registerDevice = (route) => route.fulfill({ status: 409, json: {} });
  await fillForm(page, { serialNumber: 'SECOND-123' });
  await submit(page);
  await expect(panel(page).getByRole('alert')).toHaveText(
    'Registration conflicts with an existing record. Check the serial number.',
  );
  await expect(panel(page).getByRole('status')).toHaveCount(0);
});

test('sign-out removes a pending store lookup and its late response cannot restore the form', async ({
  page,
  services,
}) => {
  const gate = deferred();
  let completed = 0;
  services.registrationStores = async (route) => {
    await gate.promise;
    try {
      await route.fulfill({ json: fictionalRegistrationStores });
    } finally {
      completed += 1;
    }
  };
  try {
    await signIn(page, '/devices');
    await expect(panel(page).getByRole('status')).toHaveText(
      'Loading available stores…',
    );
    await expect
      .poll(() => services.registrationStoreTokens.length)
      .toBeGreaterThan(0);
    await page.getByRole('button', { name: 'Sign out', exact: true }).click();
    await expect(page.getByLabel('Email', { exact: true })).toBeVisible();
  } finally {
    gate.resolve();
  }
  await expect
    .poll(() => completed)
    .toBe(services.registrationStoreTokens.length);
  await expect(panel(page)).toHaveCount(0);
});

test('a registration response arriving after sign-out does not restore the panel', async ({
  page,
  services,
}) => {
  const gate = deferred();
  const normalResponse = services.registerDevice;
  services.registerDevice = async (route) => {
    await gate.promise;
    await normalResponse(route);
  };
  let response: ReturnType<Page['waitForResponse']> | undefined;
  try {
    await signIn(page, '/devices');
    await fillForm(page);
    response = page.waitForResponse(
      (result) =>
        result.url() === 'http://127.0.0.1:3002/api/devices' &&
        result.request().method() === 'POST',
    );
    await submit(page);
    await expect.poll(() => services.registrationCalls.length).toBe(1);
    await page.getByRole('button', { name: 'Sign out', exact: true }).click();
    await expect(page.getByLabel('Email', { exact: true })).toBeVisible();
  } finally {
    gate.resolve();
  }
  await response;
  await expect(panel(page)).toHaveCount(0);
  await expect(page.getByLabel('Email', { exact: true })).toBeVisible();
});

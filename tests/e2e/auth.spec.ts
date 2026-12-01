import {
  test,
  expect,
  authPanel,
  fictionalEmail,
  fictionalPassword,
  fictionalStaff,
  signIn,
} from './helpers/auth-mock';

test('shows the sign-in form without an existing session', async ({
  page,
  services,
}) => {
  await page.goto('/');

  await expect(page.getByLabel('Email', { exact: true })).toBeVisible();
  await expect(page.getByLabel('Password', { exact: true })).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Sign in', exact: true }),
  ).toBeEnabled();
  await expect(
    page.getByRole('button', { name: 'Sign out', exact: true }),
  ).toHaveCount(0);
  expect(services.signInCalls).toHaveLength(0);
  expect(services.staffTokens).toHaveLength(0);
});

const credentialsError =
  'Unable to sign in. Check your credentials and try again.';
const accessError = 'Unable to check staff access. Please try again';

test('required fields prevent an empty form from being submitted', async ({
  page,
  services,
}) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  expect(
    await page
      .getByLabel('Email', { exact: true })
      .evaluate((element: HTMLInputElement) => element.validity.valid),
  ).toBe(false);
  expect(services.signInCalls).toHaveLength(0);
});

test('shows a generic error for rejected credentials and permits another attempt', async ({
  page,
  services,
}) => {
  services.signIn = (route) =>
    route.fulfill({
      status: 400,
      json: {
        code: 'invalid_credentials',
        message: 'Private provider error details',
      },
    });
  await signIn(page);
  await expect(authPanel(page).getByRole('alert')).toHaveText(credentialsError);
  await expect(
    page.getByRole('button', { name: 'Sign in', exact: true }),
  ).toBeEnabled();
  await expect(
    page.getByRole('button', { name: 'Sign out', exact: true }),
  ).toHaveCount(0);
  expect(services.staffTokens).toHaveLength(0);
  services.signIn = (route) => route.fulfill({ json: services.session });
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(authPanel(page)).toContainText('Role: STORE_STAFF');
  await expect(authPanel(page).getByRole('alert')).toHaveCount(0);
});

test('handles a sign-in network failure and re-enables the form', async ({
  page,
  services,
}) => {
  services.signIn = (route) => route.abort();
  await signIn(page);

  await expect(authPanel(page).getByRole('alert')).toHaveText(credentialsError);
  await expect(
    page.getByRole('button', { name: 'Sign in', exact: true }),
  ).toBeEnabled();
  await expect(
    page.getByRole('button', { name: 'Sign out', exact: true }),
  ).toHaveCount(0);
  expect(services.staffTokens).toHaveLength(0);
});

test('disables sign-in while pending and ignores duplicate submissions', async ({
  page,
  services,
}) => {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  services.signIn = async (route) => {
    await gate;
    await route.fulfill({
      status: 400,
      json: { message: 'Invalid credentials' },
    });
  };
  try {
    await signIn(page);
    await expect(
      page.getByRole('button', { name: 'Signing in…', exact: true }),
    ).toBeDisabled();
    await expect.poll(() => services.signInCalls.length).toBe(1);
    await page.locator('form.sign-in-form').dispatchEvent('submit');
    expect(services.signInCalls).toHaveLength(1);
  } finally {
    release();
  }
  await expect(authPanel(page).getByRole('alert')).toHaveText(credentialsError);
  await expect(
    page.getByRole('button', { name: 'Sign in', exact: true }),
  ).toBeEnabled();
});

test('signs in and sends the token to NestJS without trimming the password', async ({
  page,
  services,
}) => {
  await signIn(page);
  await expect(authPanel(page)).toContainText(
    `Staff ID: ${fictionalStaff.staffId}`,
  );
  await expect(authPanel(page)).toContainText('Role: STORE_STAFF');
  await expect(authPanel(page)).toContainText('Assigned stores: 1');
  await expect(page.getByLabel('Password', { exact: true })).toHaveCount(0);
  expect(services.signInCalls).toMatchObject([
    { email: fictionalEmail, password: fictionalPassword },
  ]);
  expect(services.staffTokens.length).toBeGreaterThan(0);
  expect(
    services.staffTokens.every(
      (token) => token === `Bearer ${services.session.access_token}`,
    ),
  ).toBe(true);
});

test('restores the session after reload and fetches current permissions again', async ({
  page,
  services,
}) => {
  await signIn(page);
  await expect(authPanel(page)).toContainText('Assigned stores: 1');
  const previousLookups = services.staffTokens.length;
  services.staff = (route) =>
    route.fulfill({
      json: { ...fictionalStaff, role: 'SUPPORT_STAFF', storeIds: [] },
    });
  await page.reload();
  await expect(authPanel(page)).toContainText('Role: SUPPORT_STAFF');
  await expect(authPanel(page)).toContainText('Assigned stores: 0');
  expect(services.signInCalls).toHaveLength(1);
  expect(services.staffTokens.length).toBeGreaterThan(previousLookups);
});

test('shows checking staff access while the API request is pending', async ({
  page,
  services,
}) => {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  services.staff = async (route) => {
    await gate;
    await route.fulfill({ json: fictionalStaff });
  };
  try {
    await signIn(page);
    await expect(authPanel(page).getByRole('status')).toHaveText(
      'Checking staff access…',
    );
    await expect(
      page.getByRole('button', { name: 'Sign out', exact: true }),
    ).toBeEnabled();
  } finally {
    release();
  }
  await expect(authPanel(page)).toContainText('Role: STORE_STAFF');
});

for (const scenario of [
  {
    status: 401,
    message:
      'Your session could not be verified. Please sign out and sign in again.',
  },
  {
    status: 403,
    message:
      'Your account does not have active staff access. Contact an administrator.',
  },
  { status: 500, message: accessError },
  { status: 503, message: accessError },
]) {
  test(`handles staff API status ${scenario.status} and still allows sign-out`, async ({
    page,
    services,
  }) => {
    services.staff = (route) =>
      route.fulfill({
        status: scenario.status,
        json: { message: 'Private backend details' },
      });
    await signIn(page);
    await expect(authPanel(page).getByRole('alert')).toHaveText(
      scenario.message,
    );
    await expect(authPanel(page)).not.toContainText('Staff ID:');
    await page.getByRole('button', { name: 'Sign out', exact: true }).click();
    await expect(page.getByLabel('Email', { exact: true })).toBeVisible();
    await expect(authPanel(page).getByRole('alert')).toHaveCount(0);
  });
}

test('handles an unreachable staff API without displaying permissions', async ({
  page,
  services,
}) => {
  services.staff = (route) => route.abort();
  await signIn(page);
  await expect(authPanel(page).getByRole('alert')).toHaveText(accessError);
  await expect(authPanel(page)).not.toContainText('Staff ID:');
  await expect(
    page.getByRole('button', { name: 'Sign out', exact: true }),
  ).toBeEnabled();
});

for (const invalidBody of [
  { ...fictionalStaff, role: 'SUPER_ADMIN' },
  { ...fictionalStaff, staffId: 'not-a-uuid' },
  { ...fictionalStaff, storeIds: ['not-a-uuid'] },
]) {
  test(`rejects malformed staff response ${JSON.stringify(invalidBody)}`, async ({
    page,
    services,
  }) => {
    services.staff = (route) => route.fulfill({ json: invalidBody });
    await signIn(page);
    await expect(authPanel(page).getByRole('alert')).toHaveText(accessError);
    await expect(authPanel(page)).not.toContainText('Staff ID:');
  });
}

test('rejects a successful response containing invalid JSON', async ({
  page,
  services,
}) => {
  services.staff = (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: '{invalid',
    });
  await signIn(page);
  await expect(authPanel(page).getByRole('alert')).toHaveText(accessError);
});

test('signs out locally, stays signed out after reload, and can sign in again', async ({
  page,
  services,
}) => {
  await signIn(page);
  await expect(authPanel(page)).toContainText('Role: STORE_STAFF');
  await page.getByRole('button', { name: 'Sign out', exact: true }).click();
  await expect(page.getByLabel('Email', { exact: true })).toBeVisible();
  await expect(page.getByLabel('Password', { exact: true })).toHaveValue('');
  await expect(authPanel(page)).not.toContainText('Staff ID:');
  await expect.poll(() => services.signOutScopes).toEqual(['local']);
  const lookupsAfterSignOut = services.staffTokens.length;
  await page.reload();
  await expect(page.getByLabel('Email', { exact: true })).toBeVisible();
  expect(services.staffTokens).toHaveLength(lookupsAfterSignOut);
  await signIn(page);
  await expect(authPanel(page)).toContainText('Assigned stores: 1');
  expect(services.signInCalls).toHaveLength(2);
});

test('local sign-out clears the screen even when remote logout fails', async ({
  page,
  services,
}) => {
  services.signOut = (route) =>
    route.fulfill({
      status: 500,
      json: { message: 'Fictional logout failure' },
    });
  await signIn(page);
  await expect(authPanel(page)).toContainText('Role: STORE_STAFF');
  await page.getByRole('button', { name: 'Sign out', exact: true }).click();
  await expect(page.getByLabel('Email', { exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByLabel('Email', { exact: true })).toBeVisible();
  await expect(authPanel(page)).not.toContainText('Staff ID:');
});

test('a staff response arriving after sign-out cannot restore staff details', async ({
  page,
  services,
}) => {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  let finishResponse!: () => void;
  const responseFinished = new Promise<void>((resolve) => {
    finishResponse = resolve;
  });
  services.staff = async (route) => {
    await gate;
    try {
      await route.fulfill({ json: fictionalStaff });
    } finally {
      finishResponse();
    }
  };
  try {
    await signIn(page);
    await expect(authPanel(page).getByRole('status')).toHaveText(
      'Checking staff access…',
    );
    await expect.poll(() => services.staffTokens.length).toBeGreaterThan(0);
    await page.getByRole('button', { name: 'Sign out', exact: true }).click();
    await expect(page.getByLabel('Email', { exact: true })).toBeVisible();
  } finally {
    release();
  }
  await responseFinished;
  await expect.poll(() => services.signOutScopes.length).toBe(1);
  await expect(
    page.getByRole('button', { name: 'Sign out', exact: true }),
  ).toHaveCount(0);
  await expect(authPanel(page)).not.toContainText('Staff ID:');
});

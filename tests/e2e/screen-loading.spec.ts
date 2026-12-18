import { test, expect, signIn } from './helpers/auth-mock';

test('a failed screen download preserves navigation and recovers after an explicit reload', async ({
  page,
  services,
}) => {
  let unavailable = true;
  await page.route('**/src/screens/claims-screen.tsx*', (route) =>
    unavailable ? route.abort() : route.continue(),
  );
  await signIn(page);
  await expect(
    page.getByRole('region', { name: 'Recent claims' }).getByRole('table'),
  ).toBeVisible();
  const initialListCalls = services.claimListCalls.length;
  await page.getByRole('link', { name: 'Claims', exact: true }).click();
  const failure = page.getByRole('region', { name: 'Screen unavailable' });
  await expect(failure.getByRole('alert')).toContainText(
    'Please reload the screen',
  );
  expect(services.claimListCalls).toHaveLength(initialListCalls);
  await expect(
    page.getByRole('button', { name: 'Sign out', exact: true }),
  ).toBeEnabled();
  await page.getByRole('link', { name: 'Overview', exact: true }).click();
  await expect(
    page.getByRole('region', { name: 'Operational dashboard' }),
  ).toBeVisible();
  await expect(failure).toHaveCount(0);
  await page.getByRole('link', { name: 'Claims', exact: true }).click();
  await expect(failure).toBeVisible();
  unavailable = false;
  await failure.getByRole('button', { name: 'Reload screen' }).click();
  await expect(
    page
      .getByRole('region', { name: 'Claims', exact: true })
      .getByRole('table'),
  ).toBeVisible();
  await expect(page).toHaveURL('/claims');
  await expect(failure).toHaveCount(0);
});

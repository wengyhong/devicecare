import {
  test,
  expect,
  signIn,
  fictionalStaff,
  fictionalClaimDetails,
} from './helpers/auth-mock.js';

const assessment = {
  id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  assessorId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
  findings: 'Fictional device does not power on.\nCharging port is damaged.',
  createdAt: '2026-12-04T04:00:00.000Z',
  assessor: {
    id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
    displayName: 'Fictional Recorded Assessor',
  },
};

for (const role of [
  'STORE_STAFF',
  'SUPPORT_STAFF',
  'WAREHOUSE_STAFF',
  'ADMIN',
]) {
  test(`shows read-only saved findings for a server-authorised ${role} claim read`, async ({
    page,
    services,
  }) => {
    services.staff = (route) =>
      route.fulfill({ json: { ...fictionalStaff, role } });
    services.getClaimDetails = (route) =>
      route.fulfill({
        json: {
          ...fictionalClaimDetails,
          status: 'DECISION_PENDING',
          assessment,
        },
      });
    await signIn(page);
    await page
      .getByRole('region', { name: 'Claims', exact: true })
      .getByRole('button', { name: fictionalClaimDetails.id, exact: true })
      .click();
    const section = page.getByRole('region', {
      name: 'Assessment',
      exact: true,
    });
    await expect(
      section.getByRole('heading', { name: 'Assessment', exact: true }),
    ).toBeVisible();
    await expect(section.getByRole('definition').first()).toHaveText(
      assessment.findings,
    );
    await expect(section.getByRole('definition').first()).toHaveCSS(
      'white-space',
      'pre-wrap',
    );
    await expect(
      section.getByText(assessment.assessor.displayName, { exact: true }),
    ).toBeVisible();
    await expect(section.locator('time')).toHaveAttribute(
      'datetime',
      assessment.createdAt,
    );
    await expect(section.getByRole('textbox')).toHaveCount(0);
    await expect(section.getByRole('button')).toHaveCount(0);
  });
}

test('shows an honest empty state before an assessment is recorded', async ({
  page,
}) => {
  await signIn(page);
  await page
    .getByRole('region', { name: 'Claims', exact: true })
    .getByRole('button', { name: fictionalClaimDetails.id, exact: true })
    .click();
  const section = page.getByRole('region', { name: 'Assessment', exact: true });
  await expect(
    section.getByText('No assessment recorded yet.', { exact: true }),
  ).toBeVisible();
  await expect(section.getByRole('definition')).toHaveCount(0);
});

test('renders findings and the recorded assessor name as escaped text', async ({
  page,
  services,
}) => {
  const findings = '<img src=x onerror=alert(1)>\nFictional findings.';
  const displayName = '<script>alert(1)</script> Fictional Assessor';
  services.getClaimDetails = (route) =>
    route.fulfill({
      json: {
        ...fictionalClaimDetails,
        status: 'DECISION_PENDING',
        assessment: {
          ...assessment,
          findings,
          assessor: { ...assessment.assessor, displayName },
        },
      },
    });
  await signIn(page);
  await page
    .getByRole('region', { name: 'Claims', exact: true })
    .getByRole('button', { name: fictionalClaimDetails.id, exact: true })
    .click();
  const section = page.getByRole('region', { name: 'Assessment', exact: true });
  await expect(section.getByRole('definition').first()).toHaveText(findings);
  await expect(section.getByText(displayName, { exact: true })).toBeVisible();
  await expect(section.locator('img, script')).toHaveCount(0);
});

for (const { timezoneId, expected } of [
  { timezoneId: 'UTC', expected: '04/12/2026, 04:00:00' },
  { timezoneId: 'Asia/Kuala_Lumpur', expected: '04/12/2026, 12:00:00' },
]) {
  test.describe(`Assessment completion time in ${timezoneId}`, () => {
    test.use({ timezoneId, locale: 'en-GB' });
    test('displays local time while retaining the UTC instant', async ({
      page,
      services,
    }) => {
      services.getClaimDetails = (route) =>
        route.fulfill({
          json: {
            ...fictionalClaimDetails,
            status: 'DECISION_PENDING',
            assessment,
          },
        });
      await signIn(page);
      await page
        .getByRole('region', { name: 'Claims', exact: true })
        .getByRole('button', { name: fictionalClaimDetails.id, exact: true })
        .click();
      const time = page
        .getByRole('region', { name: 'Assessment', exact: true })
        .locator('time');
      await expect(time).toHaveAttribute('datetime', assessment.createdAt);
      await expect(time).toHaveText(expected);
    });
  });
}

import type { Page } from '@playwright/test';
import {
  expect,
  fictionalClaimDetails,
  fictionalStaff,
  signIn,
  test,
} from './helpers/auth-mock.js';

const preview = {
  id: '11111111-1111-4111-8111-111111111111',
  eventId: '22222222-2222-4222-8222-222222222222',
  claimId: fictionalClaimDetails.id,
  title: 'Claim acknowledgement',
  body: 'Your fictional claim was submitted.',
  createdAt: '2026-12-14T08:11:41.581Z',
};
const inbox = (page: Page) =>
  page.getByRole('region', { name: 'Notification preview inbox' });

test.beforeEach(({ services }) => {
  services.staff = (route) =>
    route.fulfill({ json: { ...fictionalStaff, role: 'ADMIN' } });
});

test('loads authenticated previews, navigates and refreshes pages, then opens the related claim', async ({
  page,
  services,
}) => {
  const calls: number[] = [];
  services.getNotificationPreviews = (route) => {
    const request = route.request();
    const params = new URL(request.url()).searchParams;
    const requestedPage = Number(params.get('page'));
    calls.push(requestedPage);
    expect(params.get('pageSize')).toBe('20');
    expect(request.headers().authorization).toBe(
      `Bearer ${services.session.access_token}`,
    );
    return route.fulfill({
      json: {
        items: [{ ...preview, title: `Preview page ${requestedPage}` }],
        total: 21,
        page: requestedPage,
        pageSize: 20,
      },
    });
  };
  await signIn(page, '/automation/previews');
  const panel = inbox(page);
  await expect(panel.getByText('Preview page 1')).toBeVisible();
  await expect(panel.getByRole('button', { name: 'Previous' })).toBeDisabled();
  await panel.getByRole('button', { name: 'Next' }).click();
  await expect(panel.getByText('Preview page 2')).toBeVisible();
  await expect(panel.getByRole('button', { name: 'Next' })).toBeDisabled();
  const beforeRefresh = calls.length;
  await panel.getByRole('button', { name: 'Refresh previews' }).click();
  await expect(panel.getByText('Preview page 2')).toBeVisible();
  expect(calls.slice(beforeRefresh)).toEqual([2]);
  await panel.getByRole('button', { name: 'Previous' }).click();
  await expect(panel.getByText('Preview page 1')).toBeVisible();
  await panel.getByRole('button', { name: /View claim/ }).click();
  await expect(
    page.getByRole('region', { name: 'Claim details', exact: true }),
  ).toContainText(fictionalClaimDetails.purchase.device.serialNumber);
});

test('keeps the inbox hidden and makes no inbox request for store staff', async ({
  page,
  services,
}) => {
  let calls = 0;
  services.staff = (route) => route.fulfill({ json: fictionalStaff });
  services.getNotificationPreviews = (route) => {
    calls++;
    return route.fulfill({ status: 403 });
  };
  await signIn(page, '/automation/previews');
  await expect(page.getByRole('alert')).toHaveText(
    'Your staff role does not have access to this screen.',
  );
  await expect(inbox(page)).toHaveCount(0);
  expect(calls).toBe(0);
});

test('rejects malformed responses and recovers to an empty inbox on refresh', async ({
  page,
  services,
}) => {
  services.getNotificationPreviews = (route) =>
    route.fulfill({
      json: {
        items: [{ ...preview, claimId: 'malformed-id' }],
        total: 1,
        page: 1,
        pageSize: 20,
      },
    });
  await signIn(page, '/automation/previews');
  const panel = inbox(page);
  await expect(panel.getByRole('alert')).toHaveText(
    'Unable to load notification previews. Please try again.',
  );
  await expect(panel.getByText(preview.body)).toHaveCount(0);
  services.getNotificationPreviews = (route) =>
    route.fulfill({ json: { items: [], total: 0, page: 1, pageSize: 20 } });
  await panel.getByRole('button', { name: 'Refresh previews' }).click();
  await expect(
    panel.getByText('No notification previews on this page.'),
  ).toBeVisible();
});

test('shows the permission error if the API denies an inbox request', async ({
  page,
  services,
}) => {
  services.getNotificationPreviews = (route) => route.fulfill({ status: 403 });
  await signIn(page, '/automation/previews');
  await expect(inbox(page).getByRole('alert')).toHaveText(
    'Admin access is required to view notification previews.',
  );
});

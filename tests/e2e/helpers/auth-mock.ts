import { test as base, expect } from '@playwright/test';
import type { Page, Route } from '@playwright/test';

const appOrigin = 'http://127.0.0.1:5174';
const apiOrigin = 'http://127.0.0.1:3002';
const authOrigin = 'https://devicecaretest.supabase.co';
export const fictionalPassword = ' Fictional browser test password! ';
export const fictionalEmail = 'staff@example.invalid';
export const fictionalStaff = {
  staffId: '22222222-2222-4222-8222-222222222222',
  role: 'STORE_STAFF',
  storeIds: ['33333333-3333-4333-8333-333333333333'],
};

type Handler = (route: Route) => Promise<void>;
type MockServices = {
  session: ReturnType<typeof createFictionalSession>;
  signIn: Handler;
  staff: Handler;
  signOut: Handler;
  signInCalls: { email: string; password: string }[];
  staffTokens: (string | undefined)[];
  signOutScopes: (string | null)[];
};

function createFictionalSession() {
  const now = Math.floor(Date.now() / 1000);
  const user = {
    id: '11111111-1111-4111-8111-111111111111',
    aud: 'authenticated',
    role: 'authenticated',
    email: fictionalEmail,
    app_metadata: { provider: 'email', providers: ['email'] },
    user_metadata: {},
    created_at: new Date().toISOString(),
  };
  const encode = (value: unknown) =>
    Buffer.from(JSON.stringify(value)).toString('base64url');
  // No real signature: these fixtures test the browser, not token verification.
  const token = [
    encode({ alg: 'ES256', typ: 'JWT' }),
    encode({
      sub: user.id,
      iss: `${authOrigin}/auth/v1`,
      aud: 'authenticated',
      role: 'authenticated',
      session_id: '44444444-4444-4444-8444-444444444444',
      is_anonymous: false,
      iat: now,
      exp: now + 3600,
    }),
    'fictional-signature',
  ].join('.');
  return {
    access_token: token,
    refresh_token: 'fictional-refresh-token',
    token_type: 'bearer',
    expires_in: 3600,
    expires_at: now + 3600,
    user,
  };
}

export const test = base.extend<{ services: MockServices }>({
  services: [
    async ({ page }, use) => {
      const session = createFictionalSession();
      const services: MockServices = {
        session,
        signIn: (route) => route.fulfill({ json: session }),
        staff: (route) => route.fulfill({ json: fictionalStaff }),
        signOut: (route) => route.fulfill({ status: 204 }),
        signInCalls: [],
        staffTokens: [],
        signOutScopes: [],
      };
      const unexpectedRequests: string[] = [];
      await page.route('**/*', async (route) => {
        const request = route.request();
        const url = new URL(request.url());
        if (url.origin === appOrigin) {
          await route.continue();
          return;
        }
        if (
          [apiOrigin, authOrigin].includes(url.origin) &&
          request.method() === 'OPTIONS'
        ) {
          await route.fulfill({
            status: 204,
            headers: {
              'access-control-allow-origin': appOrigin,
              'access-control-allow-methods': 'GET,POST,OPTIONS',
              'access-control-allow-headers': '*',
            },
          });
          return;
        }
        if (url.origin === apiOrigin && url.pathname === '/api/health') {
          await route.fulfill({
            json: {
              status: 'ok',
              service: 'devicecare-api',
              timestamp: new Date().toISOString(),
              checks: { database: 'not_checked' },
            },
          });
          return;
        }
        if (url.origin === apiOrigin && url.pathname === '/api/auth/me') {
          services.staffTokens.push(request.headers().authorization);
          await services.staff(route);
          return;
        }
        if (
          url.origin === authOrigin &&
          url.pathname === '/auth/v1/token' &&
          url.searchParams.get('grant_type') === 'password'
        ) {
          services.signInCalls.push(request.postDataJSON());
          await services.signIn(route);
          return;
        }
        if (url.origin === authOrigin && url.pathname === '/auth/v1/user') {
          await route.fulfill({ json: session.user });
          return;
        }
        if (url.origin === authOrigin && url.pathname === '/auth/v1/logout') {
          services.signOutScopes.push(url.searchParams.get('scope'));
          await services.signOut(route);
          return;
        }
        unexpectedRequests.push(
          `${request.method()} ${url.origin}${url.pathname}`,
        );
        await route.abort();
      });
      await use(services);
      expect(unexpectedRequests).toEqual([]);
    },
    { auto: true },
  ],
});

export { expect };
export function authPanel(page: Page) {
  return page.getByRole('region', { name: 'Staff authentication' });
}
export async function signIn(page: Page) {
  await page.goto('/');
  await page.getByLabel('Email', { exact: true }).fill(fictionalEmail);
  await page.getByLabel('Password', { exact: true }).fill(fictionalPassword);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
}

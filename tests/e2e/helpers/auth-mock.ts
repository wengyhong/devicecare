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

export const fictionalRegistrationStores = [
  {
    id: fictionalStaff.storeIds[0],
    code: 'KL001',
    name: 'Fictional Central Store',
  },
];

export const fictionalRegisteredDevice = {
  id: '55555555-5555-4555-8555-555555555555',
  serialNumber: 'DEMO-123',
  brand: 'Fictional Devices',
  modelName: 'Demo Phone',
  purchase: {
    id: '66666666-6666-4666-8666-666666666666',
    storeId: fictionalRegistrationStores[0].id,
    purchasedOn: '2026-12-02',
    warrantyMonths: 12,
  },
};

type FictionalRegistrationInput = {
  storeId: string;
  serialNumber: string;
  brand: string;
  modelName: string;
  purchasedOn: string;
  warrantyMonths: number;
};

export const fictionalCreatedClaim = {
  id: '77777777-7777-4777-8777-777777777777',
  purchaseRecordId: fictionalRegisteredDevice.purchase.id,
  type: 'WARRANTY',
  status: 'SUBMITTED',
  description: 'Fictional device does not power on.',
  version: 1,
  createdAt: '2026-12-03T04:00:00.000Z',
};

export const fictionalClaimList = {
  items: [
    {
      id: fictionalCreatedClaim.id,
      type: fictionalCreatedClaim.type,
      status: fictionalCreatedClaim.status,
      createdAt: fictionalCreatedClaim.createdAt,
      serialNumber: fictionalRegisteredDevice.serialNumber,
      store: {
        code: fictionalRegistrationStores[0].code,
        name: fictionalRegistrationStores[0].name,
      },
    },
  ],
  total: 1,
  page: 1,
  pageSize: 20,
};

type Handler = (route: Route) => Promise<void>;
export const fictionalClaimDetails = {
  id: fictionalCreatedClaim.id,
  type: fictionalCreatedClaim.type,
  status: fictionalCreatedClaim.status,
  description: fictionalCreatedClaim.description,
  version: fictionalCreatedClaim.version,
  createdAt: fictionalCreatedClaim.createdAt,
  updatedAt: fictionalCreatedClaim.createdAt,
  resolvedAt: null,
  assignedAssessor: null,
  decision: null,
  completion: null,
  assessment: null,
  purchase: {
    id: fictionalRegisteredDevice.purchase.id,
    purchasedOn: fictionalRegisteredDevice.purchase.purchasedOn,
    warrantyMonths: fictionalRegisteredDevice.purchase.warrantyMonths,
    device: {
      serialNumber: fictionalRegisteredDevice.serialNumber,
      brand: fictionalRegisteredDevice.brand,
      modelName: fictionalRegisteredDevice.modelName,
    },
    store: {
      code: fictionalRegistrationStores[0].code,
      name: fictionalRegistrationStores[0].name,
    },
  },
};
export const fictionalClaimHistory = [
  {
    id: '99999999-9999-4999-8999-999999999999',
    claimVersion: 1,
    action: 'CLAIM_SUBMITTED',
    fromStatus: null,
    toStatus: 'SUBMITTED',
    createdAt: fictionalCreatedClaim.createdAt,
    actor: { id: fictionalStaff.staffId, displayName: 'Fictional Store Staff' },
    changes: {
      purchaseRecordId: fictionalCreatedClaim.purchaseRecordId,
      type: fictionalCreatedClaim.type,
      description: fictionalCreatedClaim.description,
      policyVersion: 'v1',
      evaluationDate: '2026-12-03',
      purchaseDate: '2026-12-02',
      warrantyMonths: 12,
      returnWindowDays: 14,
    },
  },
];

export type MockServices = {
  getOutboxEvents: Handler;
  getNotificationPreviews: Handler;
  outboxEventListCalls: {
    url: string;
    method: string;
    authorization: string | undefined;
  }[];
  getDashboard: Handler;
  dashboardCalls: { authorization: string | undefined }[];
  completeAction: Handler;
  actionCompletionCalls: {
    url: string;
    method: string;
    authorization: string | undefined;
    contentType: string | undefined;
    body: unknown;
  }[];
  recordDecision: Handler;
  decisionCalls: {
    url: string;
    method: string;
    authorization: string | undefined;
    contentType: string | undefined;
    body: unknown;
  }[];
  completeAssessment: Handler;
  assessmentCompletionCalls: {
    url: string;
    method: string;
    authorization: string | undefined;
    contentType: string | undefined;
    body: unknown;
  }[];
  beginAssessment: Handler;
  assessmentStartCalls: {
    url: string;
    method: string;
    authorization: string | undefined;
    contentType: string | undefined;
    body: unknown;
  }[];
  getAssignableAssessors: Handler;
  assignAssessor: Handler;
  assessorDirectoryCalls: { authorization: string | undefined }[];
  assignmentCalls: {
    url: string;
    method: string;
    authorization: string | undefined;
    body: unknown;
  }[];
  session: ReturnType<typeof createFictionalSession>;
  signIn: Handler;
  staff: Handler;
  signOut: Handler;
  registrationStores: Handler;
  registrationStoreTokens: (string | undefined)[];
  lookupDevice: Handler;
  lookupCalls: {
    url: string;
    authorization: string | undefined;
    method: string;
  }[];
  registerDevice: Handler;
  createClaim: Handler;
  getClaims: Handler;
  getClaimDetails: Handler;
  getClaimHistory: Handler;
  getReplyDrafts: Handler;
  replyDraftListCalls: {
    url: string;
    authorization: string | undefined;
    method: string;
  }[];
  getClaimAttachments: Handler;
  uploadClaimPhoto: Handler;
  photoUploadCalls: {
    url: string;
    method: string;
    authorization: string | undefined;
    contentType: string | undefined;
  }[];
  getPhotoAccessUrl: Handler;
  attachmentListCalls: {
    url: string;
    authorization: string | undefined;
    method: string;
  }[];
  photoAccessCalls: {
    url: string;
    authorization: string | undefined;
    method: string;
  }[];
  claimHistoryCalls: {
    url: string;
    authorization: string | undefined;
    method: string;
  }[];
  claimDetailCalls: {
    url: string;
    authorization: string | undefined;
    method: string;
  }[];
  claimListCalls: {
    url: string;
    authorization: string | undefined;
    method: string;
  }[];
  claimCalls: {
    body: unknown;
    authorization: string | undefined;
    contentType: string | undefined;
    method: string;
    url: string;
  }[];
  registrationCalls: {
    body: unknown;
    authorization: string | undefined;
    contentType: string | undefined;
  }[];
  signInCalls: { email: string; password: string }[];
  staffTokens: (string | undefined)[];
  signOutScopes: (string | null)[];
};

export function createFictionalSession(expiresInSeconds = 3600) {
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
      exp: now + expiresInSeconds,
    }),
    'fictional-signature',
  ].join('.');
  return {
    access_token: token,
    refresh_token: 'fictional-refresh-token',
    token_type: 'bearer',
    expires_in: expiresInSeconds,
    expires_at: now + expiresInSeconds,
    user,
  };
}

export const test = base.extend<{ services: MockServices }>({
  services: [
    async ({ page }, use) => {
      const session = createFictionalSession();
      const services: MockServices = {
        getOutboxEvents: (route) =>
          route.fulfill({
            json: { items: [], total: 0, page: 1, pageSize: 20 },
          }),
        outboxEventListCalls: [],
        getNotificationPreviews: (route) =>
          route.fulfill({
            json: { items: [], total: 0, page: 1, pageSize: 20 },
          }),
        getDashboard: (route) =>
          route.fulfill({
            json: {
              generatedAt: '2026-12-09T12:00:00.000Z',
              assessmentSlaHours: 48,
              openClaims: 0,
              claimsByStatus: {
                SUBMITTED: 0,
                ASSESSMENT: 0,
                DECISION_PENDING: 0,
                ACTION_IN_PROGRESS: 0,
                RESOLVED: 0,
              },
              claimsByStore: [],
              overdueAssessments: 0,
              averageResolutionHours: null,
              workQueue: { total: 0, items: [] },
            },
          }),
        dashboardCalls: [],
        completeAction: (route) => route.fulfill({ status: 500 }),
        actionCompletionCalls: [],
        recordDecision: (route) => route.fulfill({ status: 500 }),
        decisionCalls: [],
        completeAssessment: (route) => route.fulfill({ status: 500 }),
        assessmentCompletionCalls: [],
        beginAssessment: (route) => route.fulfill({ status: 500 }),
        assessmentStartCalls: [],
        getAssignableAssessors: (route) =>
          route.fulfill({
            json: [
              {
                id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
                displayName: 'Fictional Assessor A',
              },
              {
                id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
                displayName: 'Fictional Assessor B',
              },
            ],
          }),
        assignAssessor: (route) => route.fulfill({ status: 500 }),
        assessorDirectoryCalls: [],
        assignmentCalls: [],
        session,
        signIn: (route) => route.fulfill({ json: session }),
        staff: (route) => route.fulfill({ json: fictionalStaff }),
        signOut: (route) => route.fulfill({ status: 204 }),
        registrationStores: (route) =>
          route.fulfill({ json: fictionalRegistrationStores }),
        registrationStoreTokens: [],
        lookupDevice: (route) =>
          route.fulfill({ json: fictionalRegisteredDevice }),
        lookupCalls: [],
        registerDevice: async (route) => {
          const body = route
            .request()
            .postDataJSON() as FictionalRegistrationInput;
          await route.fulfill({
            status: 201,
            json: {
              ...fictionalRegisteredDevice,
              serialNumber: body.serialNumber.trim().toUpperCase(),
              brand: body.brand.trim(),
              modelName: body.modelName.trim(),
              purchase: {
                ...fictionalRegisteredDevice.purchase,
                storeId: body.storeId,
                purchasedOn: body.purchasedOn,
                warrantyMonths: body.warrantyMonths,
              },
            },
          });
        },
        registrationCalls: [],
        createClaim: (route) =>
          route.fulfill({ status: 201, json: fictionalCreatedClaim }),
        claimCalls: [],
        getClaims: (route) => route.fulfill({ json: fictionalClaimList }),
        claimListCalls: [],
        getClaimDetails: (route) =>
          route.fulfill({ json: fictionalClaimDetails }),
        claimDetailCalls: [],
        getClaimHistory: (route) =>
          route.fulfill({ json: fictionalClaimHistory }),
        claimHistoryCalls: [],
        getReplyDrafts: (route) => route.fulfill({ json: [] }),
        replyDraftListCalls: [],
        getClaimAttachments: (route) => route.fulfill({ json: [] }),
        uploadClaimPhoto: (route) => route.fulfill({ status: 503 }),
        photoUploadCalls: [],
        getPhotoAccessUrl: (route) => route.fulfill({ status: 404 }),
        attachmentListCalls: [],
        photoAccessCalls: [],
        signInCalls: [],
        staffTokens: [],
        signOutScopes: [],
      };
      const unexpectedRequests: string[] = [];
      await page.route('**/*', async (route) => {
        const request = route.request();
        const url = new URL(request.url());
        if (
          url.origin === apiOrigin &&
          url.pathname === '/api/automation/notification-previews' &&
          request.method() === 'GET'
        ) {
          await services.getNotificationPreviews(route);
          return;
        }
        if (
          url.origin === apiOrigin &&
          url.pathname === '/api/automation/events' &&
          request.method() === 'GET'
        ) {
          services.outboxEventListCalls.push({
            url: request.url(),
            method: request.method(),
            authorization: request.headers().authorization,
          });
          await services.getOutboxEvents(route);
          return;
        }
        if (
          url.origin === apiOrigin &&
          url.pathname === '/api/dashboard' &&
          request.method() === 'GET'
        ) {
          services.dashboardCalls.push({
            authorization: request.headers().authorization,
          });
          await services.getDashboard(route);
          return;
        }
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
              'access-control-allow-methods': 'GET,POST,PATCH,OPTIONS',
              'access-control-allow-headers': '*',
            },
          });
          return;
        }
        if (
          url.origin === apiOrigin &&
          url.pathname === '/api/claims/assignable-assessors' &&
          request.method() === 'GET'
        ) {
          services.assessorDirectoryCalls.push({
            authorization: request.headers().authorization,
          });
          await services.getAssignableAssessors(route);
          return;
        }
        if (
          url.origin === apiOrigin &&
          url.pathname.startsWith('/api/claims/') &&
          url.pathname.endsWith('/assessor') &&
          url.pathname.split('/').length === 5 &&
          request.method() === 'PATCH'
        ) {
          services.assignmentCalls.push({
            url: request.url(),
            method: request.method(),
            authorization: request.headers().authorization,
            body: request.postDataJSON(),
          });
          await services.assignAssessor(route);
          return;
        }
        if (
          url.origin === apiOrigin &&
          url.pathname.startsWith('/api/claims/') &&
          url.pathname.endsWith('/assessment/start') &&
          url.pathname.split('/').length === 6 &&
          request.method() === 'PATCH'
        ) {
          services.assessmentStartCalls.push({
            url: request.url(),
            method: request.method(),
            authorization: request.headers().authorization,
            contentType: request.headers()['content-type'],
            body: request.postDataJSON(),
          });
          await services.beginAssessment(route);
          return;
        }
        if (
          url.origin === apiOrigin &&
          url.pathname.startsWith('/api/claims/') &&
          url.pathname.endsWith('/assessment/complete') &&
          url.pathname.split('/').length === 6 &&
          request.method() === 'PATCH'
        ) {
          services.assessmentCompletionCalls.push({
            url: request.url(),
            method: request.method(),
            authorization: request.headers().authorization,
            contentType: request.headers()['content-type'],
            body: request.postDataJSON(),
          });
          await services.completeAssessment(route);
          return;
        }
        if (
          url.origin === apiOrigin &&
          url.pathname.startsWith('/api/claims/') &&
          url.pathname.endsWith('/decision') &&
          url.pathname.split('/').length === 5 &&
          request.method() === 'POST'
        ) {
          services.decisionCalls.push({
            url: request.url(),
            method: request.method(),
            authorization: request.headers().authorization,
            contentType: request.headers()['content-type'],
            body: request.postDataJSON(),
          });
          await services.recordDecision(route);
          return;
        }
        if (
          url.origin === apiOrigin &&
          url.pathname.startsWith('/api/claims/') &&
          url.pathname.endsWith('/action/complete') &&
          url.pathname.split('/').length === 6 &&
          request.method() === 'PATCH'
        ) {
          services.actionCompletionCalls.push({
            url: request.url(),
            method: request.method(),
            authorization: request.headers().authorization,
            contentType: request.headers()['content-type'],
            body: request.postDataJSON(),
          });
          await services.completeAction(route);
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
        if (
          url.origin === apiOrigin &&
          url.pathname === '/api/devices/registration-stores' &&
          request.method() === 'GET'
        ) {
          services.registrationStoreTokens.push(
            request.headers().authorization,
          );
          await services.registrationStores(route);
          return;
        }
        if (
          url.origin === apiOrigin &&
          url.pathname === '/api/devices/lookup' &&
          request.method() === 'GET'
        ) {
          services.lookupCalls.push({
            url: request.url(),
            authorization: request.headers().authorization,
            method: request.method(),
          });
          await services.lookupDevice(route);
          return;
        }
        if (
          url.origin === apiOrigin &&
          url.pathname === '/api/devices' &&
          request.method() === 'POST'
        ) {
          services.registrationCalls.push({
            body: request.postDataJSON(),
            authorization: request.headers().authorization,
            contentType: request.headers()['content-type'],
          });
          await services.registerDevice(route);
          return;
        }
        if (
          url.origin === apiOrigin &&
          url.pathname === '/api/claims' &&
          request.method() === 'GET'
        ) {
          services.claimListCalls.push({
            url: request.url(),
            authorization: request.headers().authorization,
            method: request.method(),
          });
          await services.getClaims(route);
          return;
        }
        if (
          url.origin === apiOrigin &&
          url.pathname.startsWith('/api/claims/') &&
          url.pathname.endsWith('/attachments') &&
          url.pathname.split('/').length === 5 &&
          request.method() === 'GET'
        ) {
          services.attachmentListCalls.push({
            url: request.url(),
            authorization: request.headers().authorization,
            method: request.method(),
          });
          await services.getClaimAttachments(route);
          return;
        }
        if (
          url.origin === apiOrigin &&
          /^\/api\/claims\/[^/]+\/attachments$/.test(url.pathname) &&
          request.method() === 'POST'
        ) {
          services.photoUploadCalls.push({
            url: request.url(),
            method: request.method(),
            authorization: request.headers().authorization,
            contentType: request.headers()['content-type'],
          });
          await services.uploadClaimPhoto(route);
          return;
        }
        if (
          url.origin === apiOrigin &&
          /^\/api\/claims\/[^/]+\/attachments\/[^/]+\/access-url$/.test(
            url.pathname,
          ) &&
          request.method() === 'GET'
        ) {
          services.photoAccessCalls.push({
            url: request.url(),
            authorization: request.headers().authorization,
            method: request.method(),
          });
          await services.getPhotoAccessUrl(route);
          return;
        }
        if (
          url.origin === apiOrigin &&
          /^\/api\/claims\/[^/]+\/reply-drafts$/.test(url.pathname) &&
          request.method() === 'GET'
        ) {
          services.replyDraftListCalls.push({
            url: request.url(),
            authorization: request.headers().authorization,
            method: request.method(),
          });
          await services.getReplyDrafts(route);
          return;
        }
        if (
          url.origin === apiOrigin &&
          url.pathname.startsWith('/api/claims/') &&
          url.pathname.endsWith('/history') &&
          url.pathname.split('/').length === 5 &&
          request.method() === 'GET'
        ) {
          services.claimHistoryCalls.push({
            url: request.url(),
            authorization: request.headers().authorization,
            method: request.method(),
          });
          await services.getClaimHistory(route);
          return;
        }
        if (
          url.origin === apiOrigin &&
          url.pathname.startsWith('/api/claims/') &&
          url.pathname.split('/').length === 4 &&
          request.method() === 'GET'
        ) {
          services.claimDetailCalls.push({
            url: request.url(),
            authorization: request.headers().authorization,
            method: request.method(),
          });
          await services.getClaimDetails(route);
          return;
        }
        if (url.origin === apiOrigin && url.pathname === '/api/auth/me') {
          services.staffTokens.push(request.headers().authorization);
          await services.staff(route);
          return;
        }
        if (
          url.origin === apiOrigin &&
          url.pathname === '/api/claims' &&
          request.method() === 'POST'
        ) {
          services.claimCalls.push({
            body: request.postDataJSON(),
            authorization: request.headers().authorization,
            contentType: request.headers()['content-type'],
            method: request.method(),
            url: request.url(),
          });
          await services.createClaim(route);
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
  return page.locator('section[aria-label="Staff authentication"]');
}
export async function signIn(page: Page, destination = '/') {
  await page.goto(destination);
  await page.getByLabel('Email', { exact: true }).fill(fictionalEmail);
  await page.getByLabel('Password', { exact: true }).fill(fictionalPassword);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
}

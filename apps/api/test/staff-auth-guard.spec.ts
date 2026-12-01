import 'reflect-metadata';
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  jest,
} from '@jest/globals';
import { ForbiddenException } from '@nestjs/common';
import type { ExecutionContext } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { TestingModule } from '@nestjs/testing';
import { errors } from 'jose';
import { ZodError } from 'zod';
import { StaffAccessService } from '../src/auth/staff-access.service.js';
import type { StaffAccess } from '../src/auth/staff-access.service.js';
import { StaffAuthGuard } from '../src/auth/staff-auth.guard.js';
import type { StaffRequest } from '../src/auth/staff-request.js';
import type { SupabaseTokenClaims } from '../src/auth/supabase-token.schema.js';
import { SupabaseTokenService } from '../src/auth/supabase-token.service.js';
import { StaffRole } from '../src/generated/prisma/enums.js';

describe('StaffAuthGuard', () => {
  const now = Math.floor(Date.now() / 1000);
  const claims: SupabaseTokenClaims = {
    sub: '11111111-1111-4111-8111-111111111111',
    session_id: '22222222-2222-4222-8222-222222222222',
    role: 'authenticated',
    is_anonymous: false,
    iat: now,
    exp: now + 300,
  };
  const access: StaffAccess = {
    staffId: '33333333-3333-4333-8333-333333333333',
    role: StaffRole.STORE_STAFF,
    storeIds: ['44444444-4444-4444-8444-444444444444'],
  };
  const verify = jest.fn<(token: string) => Promise<SupabaseTokenClaims>>();
  const resolve = jest.fn<(authUserId: string) => Promise<StaffAccess>>();
  let module: TestingModule | undefined;
  let guard: StaffAuthGuard;

  function createRequest(
    authorization: string | undefined = 'Bearer fictional-token',
  ) {
    const request = { headers: { authorization } } as StaffRequest;
    const context = {
      switchToHttp: () => ({ getRequest: () => request }),
    } as ExecutionContext;
    return { request, context };
  }

  beforeEach(async () => {
    module = undefined;
    verify.mockReset().mockResolvedValue(claims);
    resolve.mockReset().mockResolvedValue(access);
    module = await Test.createTestingModule({
      providers: [
        StaffAuthGuard,
        { provide: SupabaseTokenService, useValue: { verify } },
        { provide: StaffAccessService, useValue: { resolve } },
      ],
    }).compile();
    guard = module.get(StaffAuthGuard);
  });

  afterEach(async () => {
    await module?.close();
  });

  it('attaches resolved staff access to the current request and allows it to continue', async () => {
    const { request, context } = createRequest();
    await expect(guard.canActivate(context)).resolves.toBe(true);
    expect(verify).toHaveBeenCalledTimes(1);
    expect(verify).toHaveBeenCalledWith('fictional-token');
    expect(resolve).toHaveBeenCalledTimes(1);
    expect(resolve).toHaveBeenCalledWith(claims.sub);
    expect(request.staff).toBe(access);
  });

  it.each([
    undefined,
    '',
    'Basic fictional-token',
    'Bearer ',
    'Bearer one two',
  ])(
    'rejects invalid authorization header %j before calling dependencies',
    async (header) => {
      const { request, context } = createRequest();
      request.headers.authorization = header;

      await expect(guard.canActivate(context)).rejects.toMatchObject({
        status: 401,
        message: 'A bearer token is required',
      });
      expect(verify).not.toHaveBeenCalled();
      expect(resolve).not.toHaveBeenCalled();
      expect(request.staff).toBeUndefined();
    },
  );

  const tokenFailures = [
    {
      name: 'expired token',
      failure: new errors.JWTExpired('Fictional details', {}, 'exp'),
    },
    {
      name: 'invalid claims',
      failure: new errors.JWTClaimValidationFailed(
        'Fictional details',
        {},
        'aud',
      ),
    },
    {
      name: 'invalid JWT',
      failure: new errors.JWTInvalid('Fictional details'),
    },
    {
      name: 'invalid JWS',
      failure: new errors.JWSInvalid('Fictional details'),
    },
    {
      name: 'invalid signature',
      failure: new errors.JWSSignatureVerificationFailed('Fictional details'),
    },
    {
      name: 'disallowed algorithm',
      failure: new errors.JOSEAlgNotAllowed('Fictional details'),
    },
    {
      name: 'unsupported token feature',
      failure: new errors.JOSENotSupported('Fictional details'),
    },
    {
      name: 'unknown signing key',
      failure: new errors.JWKSNoMatchingKey('Fictional details'),
    },
    { name: 'invalid application claims', failure: new ZodError([]) },
  ];

  it.each(tokenFailures)(
    'returns 401 for $name without resolving staff',
    async ({ failure }) => {
      verify.mockRejectedValue(failure);
      const { request, context } = createRequest();

      await expect(guard.canActivate(context)).rejects.toMatchObject({
        status: 401,
        response: {
          statusCode: 401,
          error: 'Unauthorized',
          message: 'Invalid or expired access token',
        },
      });
      expect(resolve).not.toHaveBeenCalled();
      expect(request.staff).toBeUndefined();
    },
  );

  const verificationFailures = [
    { name: 'key discovery timeout', failure: new errors.JWKSTimeout() },
    {
      name: 'invalid key set',
      failure: new errors.JWKSInvalid('Fictional details'),
    },
    {
      name: 'invalid key',
      failure: new errors.JWKInvalid('Fictional details'),
    },
    {
      name: 'ambiguous keys',
      failure: new errors.JWKSMultipleMatchingKeys('Fictional details'),
    },
    {
      name: 'generic JOSE failure',
      failure: new errors.JOSEError('Fictional details'),
    },
    {
      name: 'network failure',
      failure: new TypeError('Fictional network details'),
    },
    { name: 'non-Error rejection', failure: 'Fictional dependency failure' },
    {
      name: 'untrusted error-shaped object',
      failure: { code: 'ERR_JWT_EXPIRED' },
    },
  ];

  it.each(verificationFailures)(
    'returns 503 for $name without resolving staff',
    async ({ failure }) => {
      verify.mockRejectedValue(failure);
      const { request, context } = createRequest();

      await expect(guard.canActivate(context)).rejects.toMatchObject({
        status: 503,
        response: {
          statusCode: 503,
          error: 'Service Unavailable',
          message: 'Authentication is temporarily unavailable',
        },
      });
      expect(resolve).not.toHaveBeenCalled();
      expect(request.staff).toBeUndefined();
    },
  );

  it('preserves a staff-access denial without attaching staff', async () => {
    const failure = new ForbiddenException('Staff access is not enabled');
    resolve.mockRejectedValue(failure);
    const { request, context } = createRequest();

    await expect(guard.canActivate(context)).rejects.toBe(failure);
    expect(resolve).toHaveBeenCalledWith(claims.sub);
    expect(request.staff).toBeUndefined();
  });

  it('propagates database failure without converting it into a token error', async () => {
    const failure = new Error('Fictional database unavailable');
    resolve.mockRejectedValue(failure);
    const { request, context } = createRequest();

    await expect(guard.canActivate(context)).rejects.toBe(failure);
    expect(request.staff).toBeUndefined();
  });

  it('uses the verified identity and resolved permissions instead of browser input', async () => {
    const { request, context } = createRequest();
    request.body = {
      authUserId: '55555555-5555-4555-8555-555555555555',
      role: StaffRole.ADMIN,
      storeIds: ['unassigned-fictional-store'],
    };

    await expect(guard.canActivate(context)).resolves.toBe(true);
    expect(resolve).toHaveBeenCalledWith(claims.sub);
    expect(request.staff).toBe(access);
  });

  it('resolves each request separately without sharing staff access', async () => {
    const otherClaims = {
      ...claims,
      sub: '55555555-5555-4555-8555-555555555555',
    };
    const otherAccess: StaffAccess = {
      staffId: '66666666-6666-4666-8666-666666666666',
      role: StaffRole.SUPPORT_STAFF,
      storeIds: [],
    };
    verify.mockResolvedValueOnce(claims).mockResolvedValueOnce(otherClaims);
    resolve.mockResolvedValueOnce(access).mockResolvedValueOnce(otherAccess);
    const first = createRequest('Bearer first-token');
    const second = createRequest('Bearer second-token');

    await expect(guard.canActivate(first.context)).resolves.toBe(true);
    await expect(guard.canActivate(second.context)).resolves.toBe(true);

    expect(verify).toHaveBeenNthCalledWith(1, 'first-token');
    expect(verify).toHaveBeenNthCalledWith(2, 'second-token');
    expect(resolve).toHaveBeenNthCalledWith(1, claims.sub);
    expect(resolve).toHaveBeenNthCalledWith(2, otherClaims.sub);
    expect(first.request.staff).toBe(access);
    expect(second.request.staff).toBe(otherAccess);
  });

  it('does not reuse successful access for a later failed request', async () => {
    const first = createRequest();
    await expect(guard.canActivate(first.context)).resolves.toBe(true);
    verify.mockRejectedValueOnce(new errors.JWTExpired('Expired', {}));
    const second = createRequest('Bearer expired-token');

    await expect(guard.canActivate(second.context)).rejects.toMatchObject({
      status: 401,
    });
    expect(first.request.staff).toBe(access);
    expect(second.request.staff).toBeUndefined();
    expect(resolve).toHaveBeenCalledTimes(1);
  });
});

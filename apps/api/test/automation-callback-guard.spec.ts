import 'reflect-metadata';
import { describe, expect, it } from '@jest/globals';
import type { ExecutionContext } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { AutomationGuard } from '../src/automation/automation-callback.guard.js';
import { AUTOMATION_CALLBACK_SECRET } from '../src/automation/automation-policy.js';

describe('Automation callback guard', () => {
  // Fictional format-valid values; never real credentials.
  const secret = 'a'.repeat(64);

  function context(authorization?: string) {
    const request = {
      headers: { authorization },
      staff: { role: 'ADMIN' },
      query: { secret },
      body: { secret, role: 'ADMIN' },
    };
    return {
      request,
      execution: {
        switchToHttp: () => ({ getRequest: () => request }),
      } as unknown as ExecutionContext,
    };
  }

  it.each([undefined, 'Bearer fictional-token', `Bearer ${secret}`])(
    'rejects all callbacks when the credential is unconfigured; case %#',
    (header) => {
      const guard = new AutomationGuard(null);
      expect(() => guard.canActivate(context(header).execution)).toThrow(
        'Automation callbacks are not configured',
      );
      try {
        guard.canActivate(context(header).execution);
      } catch (error) {
        expect(error).toMatchObject({ status: 503 });
      }
    },
  );

  it.each([`Bearer ${secret}`, `bearer ${secret}`, `Bearer\t${secret}`])(
    'accepts the configured bearer credential; case %#',
    (header) => {
      const guard = new AutomationGuard(secret);
      const { request, execution } = context(header);
      const before = structuredClone(request);
      expect(guard.canActivate(execution)).toBe(true);
      expect(request).toEqual(before);
    },
  );

  it.each([
    undefined,
    '',
    'Basic fictional-token',
    'Bearer',
    'Bearer ',
    'Bearer one two',
    `Bearer ${secret} `,
  ])('rejects missing or malformed bearer authorization; case %#', (header) => {
    expect(() =>
      new AutomationGuard(secret).canActivate(context(header).execution),
    ).toThrow('A bearer token is required');
  });

  it.each([
    'b'.repeat(64),
    `b${'a'.repeat(63)}`,
    `${'a'.repeat(63)}b`,
    `${'a'.repeat(31)}b${'a'.repeat(32)}`,
    'a'.repeat(63),
    'a'.repeat(65),
    'A'.repeat(64),
    'é'.repeat(32),
    `${secret}garbage`,
    'eyJhbGciOiJFUzI1NiJ9.fictional-admin-session.fictional-signature',
  ])(
    'rejects an incorrect credential without a buffer-length error; case %#',
    (token) => {
      expect(() =>
        new AutomationGuard(secret).canActivate(
          context(`Bearer ${token}`).execution,
        ),
      ).toThrow('Invalid automation callback credential');
    },
  );

  it('does not accept a matching credential in query/body fields or a staff admin role', () => {
    expect(() =>
      new AutomationGuard(secret).canActivate(context().execution),
    ).toThrow('A bearer token is required');
  });

  it('resolves the callback credential through its Nest injection token', async () => {
    const module = await Test.createTestingModule({
      providers: [
        AutomationGuard,
        { provide: AUTOMATION_CALLBACK_SECRET, useValue: secret },
      ],
    }).compile();
    try {
      expect(
        module
          .get(AutomationGuard)
          .canActivate(context(`Bearer ${secret}`).execution),
      ).toBe(true);
    } finally {
      await module.close();
    }
  });
});

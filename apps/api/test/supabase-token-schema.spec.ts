import { describe, expect, it } from '@jest/globals';
import { supabaseTokenSchema } from '../src/auth/supabase-token.schema.js';

describe('Supabase token claim schema', () => {
  // Fixed fixtures validate structure; they are not real or verified access tokens.
  const claims = {
    sub: '11111111-1111-4111-8111-111111111111',
    session_id: '22222222-2222-4222-8222-222222222222',
    role: 'authenticated',
    is_anonymous: false,
    exp: 1_800_003_600,
    iat: 1_800_000_000,
  };

  it('accepts expected claims and strips unrelated metadata', () => {
    const parsed = supabaseTokenSchema.parse({
      ...claims,
      email: 'fictional@example.invalid',
      user_metadata: { role: 'ADMIN', storeIds: ['fictional-store'] },
      app_metadata: { role: 'ADMIN' },
    });

    expect(parsed).toEqual(claims);
  });

  it('accepts a positive expiry timestamp and a zero issued-at timestamp', () => {
    const boundaryClaims = { ...claims, exp: 1, iat: 0 };

    expect(supabaseTokenSchema.parse(boundaryClaims)).toEqual(boundaryClaims);
  });

  it.each(Object.keys(claims))('requires the %s claim', (field) => {
    const input = Object.fromEntries(
      Object.entries(claims).filter(([key]) => key !== field),
    );

    expect(supabaseTokenSchema.safeParse(input)).toMatchObject({
      success: false,
      error: {
        issues: expect.arrayContaining([
          expect.objectContaining({ path: [field] }),
        ]),
      },
    });
  });

  const invalidClaims: {
    field: keyof typeof claims;
    value: unknown;
    reason: string;
  }[] = [
    { field: 'sub', value: '', reason: 'an empty user ID' },
    { field: 'sub', value: 'not-a-uuid', reason: 'a malformed user ID' },
    { field: 'session_id', value: '', reason: 'an empty session ID' },
    {
      field: 'session_id',
      value: 'not-a-uuid',
      reason: 'a malformed session ID',
    },
    { field: 'role', value: 'anon', reason: 'the anonymous API role' },
    {
      field: 'role',
      value: 'service_role',
      reason: 'the privileged service role',
    },
    {
      field: 'role',
      value: 'ADMIN',
      reason: 'an application role substituted for the Supabase role',
    },
    { field: 'is_anonymous', value: true, reason: 'an anonymous user session' },
    {
      field: 'is_anonymous',
      value: 'false',
      reason: 'a string instead of the anonymous-session boolean',
    },
    { field: 'exp', value: 0, reason: 'a zero expiry timestamp' },
    { field: 'exp', value: -1, reason: 'a negative expiry timestamp' },
    { field: 'exp', value: 1.5, reason: 'a fractional expiry timestamp' },
    { field: 'exp', value: '1800003600', reason: 'a string expiry timestamp' },
    { field: 'exp', value: null, reason: 'a null expiry timestamp' },
    { field: 'iat', value: -1, reason: 'a negative issued-at timestamp' },
    { field: 'iat', value: 1.5, reason: 'a fractional issued-at timestamp' },
    {
      field: 'iat',
      value: '1800000000',
      reason: 'a string issued-at timestamp',
    },
    { field: 'iat', value: null, reason: 'a null issued-at timestamp' },
  ];

  it.each(invalidClaims)('rejects $reason', ({ field, value }) => {
    const input = { ...claims, [field]: value };

    expect(supabaseTokenSchema.safeParse(input)).toMatchObject({
      success: false,
      error: {
        issues: expect.arrayContaining([
          expect.objectContaining({ path: [field] }),
        ]),
      },
    });
  });
});

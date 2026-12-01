import 'reflect-metadata';
import { describe, expect, it } from '@jest/globals';
import {
  createLocalJWKSet,
  errors,
  exportJWK,
  generateKeyPair,
  SignJWT,
} from 'jose';
import { ZodError } from 'zod';
import type { JWTPayload } from 'jose';
import { SupabaseTokenService } from '../src/auth/supabase-token.service.js';

describe('SupabaseTokenService', () => {
  async function createFixture() {
    const projectUrl = 'https://exampleproject.supabase.co';
    const { publicKey, privateKey } = await generateKeyPair('ES256');
    const publicJwk = await exportJWK(publicKey);
    const keySet = createLocalJWKSet({
      keys: [{ ...publicJwk, kid: 'test-key', alg: 'ES256' }],
    });
    const now = Math.floor(Date.now() / 1000);
    const claims: JWTPayload = {
      iss: `${projectUrl}/auth/v1`,
      aud: 'authenticated',
      sub: '11111111-1111-4111-8111-111111111111',
      session_id: '22222222-2222-4222-8222-222222222222',
      role: 'authenticated',
      is_anonymous: false,
      iat: now,
      exp: now + 300,
    };

    return {
      projectUrl,
      claims,
      service: new SupabaseTokenService(projectUrl, keySet),
      sign: (payload: JWTPayload = claims, kid = 'test-key') =>
        new SignJWT(payload)
          .setProtectedHeader({ alg: 'ES256', kid })
          .sign(privateKey),
    };
  }

  it.each(['', 'not-a-jwt', 'a.b.c'])(
    'rejects malformed token %j',
    async (token) => {
      const { service } = await createFixture();

      await expect(service.verify(token)).rejects.toBeInstanceOf(
        errors.JWSInvalid,
      );
    },
  );

  it('rejects an unsigned token', async () => {
    const { service, claims } = await createFixture();
    const header = Buffer.from(JSON.stringify({ alg: 'none' })).toString(
      'base64url',
    );
    const payload = Buffer.from(JSON.stringify(claims)).toString('base64url');

    await expect(
      service.verify(`${header}.${payload}.`),
    ).rejects.toBeInstanceOf(errors.JOSEAlgNotAllowed);
  });

  it('rejects a payload changed after signing', async () => {
    const { service, sign, claims } = await createFixture();
    const token = await sign();
    const [header, , signature] = token.split('.');
    const payload = Buffer.from(
      JSON.stringify({
        ...claims,
        sub: '33333333-3333-4333-8333-333333333333',
      }),
    ).toString('base64url');

    await expect(
      service.verify(`${header}.${payload}.${signature}`),
    ).rejects.toBeInstanceOf(errors.JWSSignatureVerificationFailed);
  });

  it('rejects a token whose key ID is absent from the trusted key set', async () => {
    const { service, sign, claims } = await createFixture();
    const token = await sign(claims, 'unknown-key');

    await expect(service.verify(token)).rejects.toBeInstanceOf(
      errors.JWKSNoMatchingKey,
    );
  });

  it.each(['iss', 'aud', 'sub', 'exp', 'iat'])(
    'rejects a signed token missing required claim %s',
    async (field) => {
      const { service, sign, claims } = await createFixture();
      const payload = Object.fromEntries(
        Object.entries(claims).filter(([key]) => key !== field),
      );
      const token = await sign(payload);

      await expect(service.verify(token)).rejects.toMatchObject({
        code: 'ERR_JWT_CLAIM_VALIDATION_FAILED',
        claim: field,
      });
    },
  );

  it('rejects a signed token before its not-before time', async () => {
    const { service, sign, claims } = await createFixture();
    const token = await sign({
      ...claims,
      nbf: Math.floor(Date.now() / 1000) + 120,
    });

    await expect(service.verify(token)).rejects.toMatchObject({
      code: 'ERR_JWT_CLAIM_VALIDATION_FAILED',
      claim: 'nbf',
    });
  });

  it.each(['session_id', 'role', 'is_anonymous'])(
    'rejects a signed token missing application-required claim %s',
    async (field) => {
      const { service, sign, claims } = await createFixture();
      const payload = Object.fromEntries(
        Object.entries(claims).filter(([key]) => key !== field),
      );
      const token = await sign(payload);

      await expect(service.verify(token)).rejects.toBeInstanceOf(ZodError);
    },
  );

  it.each([
    { field: 'sub', value: 'not-a-uuid' },
    { field: 'session_id', value: 'not-a-uuid' },
    { field: 'role', value: 'anon' },
    { field: 'role', value: 'service_role' },
    { field: 'role', value: 'ADMIN' },
    { field: 'is_anonymous', value: 'false' },
  ])('rejects a signed token with $field=$value', async ({ field, value }) => {
    const { service, sign, claims } = await createFixture();
    const token = await sign({ ...claims, [field]: value });

    await expect(service.verify(token)).rejects.toBeInstanceOf(ZodError);
  });

  it('strips untrusted role and store metadata from verified claims', async () => {
    const { service, sign, claims } = await createFixture();
    const token = await sign({
      ...claims,
      user_metadata: { role: 'ADMIN', storeIds: ['fictional-store'] },
      app_metadata: { role: 'ADMIN' },
      storeIds: ['fictional-store'],
    });
    const verified = await service.verify(token);

    expect(verified).toEqual({
      sub: claims.sub,
      session_id: claims.session_id,
      role: 'authenticated',
      is_anonymous: false,
      iat: claims.iat,
      exp: claims.exp,
    });
  });

  it.each([
    new errors.JWKSTimeout(),
    new Error('Fictional key discovery failure'),
  ])('propagates key discovery failure: %s', async (failure) => {
    const { projectUrl, sign } = await createFixture();
    const service = new SupabaseTokenService(projectUrl, async () => {
      throw failure;
    });
    const token = await sign();

    await expect(service.verify(token)).rejects.toBe(failure);
  });

  it('verifies a correctly signed token from the expected project', async () => {
    const projectUrl = 'https://exampleproject.supabase.co';
    const { publicKey, privateKey } = await generateKeyPair('ES256');
    const publicJwk = await exportJWK(publicKey);

    const keySet = createLocalJWKSet({
      keys: [{ ...publicJwk, kid: 'test-key', alg: 'ES256' }],
    });

    const service = new SupabaseTokenService(projectUrl, keySet);

    const token = await new SignJWT({
      session_id: '22222222-2222-4222-8222-222222222222',
      role: 'authenticated',
      is_anonymous: false,
      email: 'fictional@example.invalid',
    })
      .setProtectedHeader({ alg: 'ES256', kid: 'test-key' })
      .setIssuer(`${projectUrl}/auth/v1`)
      .setAudience('authenticated')
      .setSubject('11111111-1111-4111-8111-111111111111')
      .setIssuedAt()
      .setExpirationTime('5m')
      .sign(privateKey);

    const claims = await service.verify(token);

    expect(claims).toMatchObject({
      sub: '11111111-1111-4111-8111-111111111111',
      session_id: '22222222-2222-4222-8222-222222222222',
      role: 'authenticated',
      is_anonymous: false,
    });
    expect(claims).not.toHaveProperty('email');
  });

  it('rejects an anonymous user with a correctly signed token', async () => {
    const projectUrl = 'https://exampleproject.supabase.co';
    const { publicKey, privateKey } = await generateKeyPair('ES256');
    const publicJwk = await exportJWK(publicKey);
    const keySet = createLocalJWKSet({
      keys: [{ ...publicJwk, kid: 'test-key', alg: 'ES256' }],
    });
    const service = new SupabaseTokenService(projectUrl, keySet);

    const token = await new SignJWT({
      session_id: '22222222-2222-4222-8222-222222222222',
      role: 'authenticated',
      is_anonymous: true,
    })
      .setProtectedHeader({ alg: 'ES256', kid: 'test-key' })
      .setIssuer(`${projectUrl}/auth/v1`)
      .setAudience('authenticated')
      .setSubject('11111111-1111-4111-8111-111111111111')
      .setIssuedAt()
      .setExpirationTime('5m')
      .sign(privateKey);

    await expect(service.verify(token)).rejects.toBeInstanceOf(ZodError);
  });

  it('rejects a token signed by a different key', async () => {
    const projectUrl = 'https://exampleproject.supabase.co';
    const { publicKey } = await generateKeyPair('ES256');
    const publicJwk = await exportJWK(publicKey);
    const otherKeys = await generateKeyPair('ES256');

    const keySet = createLocalJWKSet({
      keys: [{ ...publicJwk, kid: 'test-key', alg: 'ES256' }],
    });

    const service = new SupabaseTokenService(projectUrl, keySet);

    const token = await new SignJWT({
      session_id: '22222222-2222-4222-8222-222222222222',
      role: 'authenticated',
      is_anonymous: false,
    })
      .setProtectedHeader({ alg: 'ES256', kid: 'test-key' })
      .setIssuer(`${projectUrl}/auth/v1`)
      .setAudience('authenticated')
      .setSubject('11111111-1111-4111-8111-111111111111')
      .setIssuedAt()
      .setExpirationTime('5m')
      .sign(otherKeys.privateKey);

    await expect(service.verify(token)).rejects.toBeInstanceOf(
      errors.JWSSignatureVerificationFailed,
    );
  });

  it.each(['issuer', 'audience'] as const)(
    'rejects a correctly signed token with the wrong %s',
    async (field) => {
      const projectUrl = 'https://exampleproject.supabase.co';
      const { publicKey, privateKey } = await generateKeyPair('ES256');
      const publicJwk = await exportJWK(publicKey);

      const keySet = createLocalJWKSet({
        keys: [{ ...publicJwk, kid: 'test-key', alg: 'ES256' }],
      });

      const service = new SupabaseTokenService(projectUrl, keySet);

      const token = await new SignJWT({
        session_id: '22222222-2222-4222-8222-222222222222',
        role: 'authenticated',
        is_anonymous: false,
      })
        .setProtectedHeader({ alg: 'ES256', kid: 'test-key' })
        .setIssuer(
          field === 'issuer'
            ? 'https://otherproject.supabase.co/auth/v1'
            : `${projectUrl}/auth/v1`,
        )
        .setAudience(
          field === 'audience' ? 'another-audience' : 'authenticated',
        )
        .setSubject('11111111-1111-4111-8111-111111111111')
        .setIssuedAt()
        .setExpirationTime('5m')
        .sign(privateKey);

      await expect(service.verify(token)).rejects.toBeInstanceOf(
        errors.JWTClaimValidationFailed,
      );
    },
  );

  it('rejects a token signed with an unexpected algorithm', async () => {
    const projectUrl = 'https://exampleproject.supabase.co';
    const { publicKey } = await generateKeyPair('ES256');
    const publicJwk = await exportJWK(publicKey);
    const keySet = createLocalJWKSet({
      keys: [{ ...publicJwk, kid: 'test-key', alg: 'ES256' }],
    });
    const service = new SupabaseTokenService(projectUrl, keySet);
    const secret = new TextEncoder().encode(
      'fictional-test-secret-at-least-32-bytes',
    );

    const token = await new SignJWT({
      session_id: '22222222-2222-4222-8222-222222222222',
      role: 'authenticated',
      is_anonymous: false,
    })
      .setProtectedHeader({ alg: 'HS256' })
      .setIssuer(`${projectUrl}/auth/v1`)
      .setAudience('authenticated')
      .setSubject('11111111-1111-4111-8111-111111111111')
      .setIssuedAt()
      .setExpirationTime('5m')
      .sign(secret);

    await expect(service.verify(token)).rejects.toBeInstanceOf(
      errors.JOSEAlgNotAllowed,
    );
  });

  it('rejects an expired token with a valid signature', async () => {
    const projectUrl = 'https://exampleproject.supabase.co';
    const { publicKey, privateKey } = await generateKeyPair('ES256');
    const publicJwk = await exportJWK(publicKey);

    const keySet = createLocalJWKSet({
      keys: [{ ...publicJwk, kid: 'test-key', alg: 'ES256' }],
    });

    const service = new SupabaseTokenService(projectUrl, keySet);
    const now = Math.floor(Date.now() / 1000);

    const token = await new SignJWT({
      session_id: '22222222-2222-4222-8222-222222222222',
      role: 'authenticated',
      is_anonymous: false,
    })
      .setProtectedHeader({ alg: 'ES256', kid: 'test-key' })
      .setIssuer(`${projectUrl}/auth/v1`)
      .setAudience('authenticated')
      .setSubject('11111111-1111-4111-8111-111111111111')
      .setIssuedAt(now - 600)
      .setExpirationTime(now - 60)
      .sign(privateKey);

    await expect(service.verify(token)).rejects.toBeInstanceOf(
      errors.JWTExpired,
    );
  });
});

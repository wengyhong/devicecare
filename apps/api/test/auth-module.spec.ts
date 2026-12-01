import 'reflect-metadata';
import { describe, expect, it, jest } from '@jest/globals';
import { ForbiddenException, Injectable } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { errors, exportJWK, generateKeyPair, SignJWT } from 'jose';
import { AuthModule } from '../src/auth/auth.module.js';
import { StaffAccessService } from '../src/auth/staff-access.service.js';
import { SupabaseTokenService } from '../src/auth/supabase-token.service.js';
import { DatabaseModule } from '../src/database/database.module.js';
import { PrismaService } from '../src/database/prisma.service.js';

@Injectable()
class AuthConsumer {
  constructor(
    readonly tokens: SupabaseTokenService,
    readonly staff: StaffAccessService,
  ) {}
}

async function createModule(projectUrl: string) {
  const findUnique = jest
    .fn<(query: unknown) => Promise<null>>()
    .mockResolvedValue(null);
  const module = await Test.createTestingModule({
    imports: [
      DatabaseModule.register('postgresql://127.0.0.1:55433/devicecare_test'),
      AuthModule.register(projectUrl),
    ],
    providers: [AuthConsumer],
  })
    .overrideProvider(PrismaService)
    .useValue({ staffProfile: { findUnique } })
    .compile();

  return { module, findUnique };
}

describe('AuthModule registration', () => {
  it('exports both shared services without fetching keys during initialization', async () => {
    const fetchMock = jest
      .spyOn(globalThis, 'fetch')
      .mockRejectedValue(new Error('Unexpected network request'));

    try {
      const { module, findUnique } = await createModule(
        'https://exampleproject.supabase.co',
      );
      try {
        await module.init();
        const consumer = module.get(AuthConsumer);

        expect(consumer.tokens).toBeInstanceOf(SupabaseTokenService);
        expect(consumer.staff).toBeInstanceOf(StaffAccessService);
        expect(consumer.tokens).toBe(module.get(SupabaseTokenService));
        expect(consumer.staff).toBe(module.get(StaffAccessService));
        expect(findUnique).not.toHaveBeenCalled();

        const authUserId = '11111111-1111-4111-8111-111111111111';
        await expect(consumer.staff.resolve(authUserId)).rejects.toThrow(
          ForbiddenException,
        );
        expect(findUnique).toHaveBeenCalledWith(
          expect.objectContaining({ where: { authUserId } }),
        );
        expect(fetchMock).not.toHaveBeenCalled();
      } finally {
        await module.close();
      }
    } finally {
      fetchMock.mockRestore();
    }
  });

  it.each([
    'https://exampleproject.supabase.co',
    'https://anotherproject.supabase.co',
  ])('uses the configured issuer and JWKS URL for %s', async (projectUrl) => {
    const { publicKey, privateKey } = await generateKeyPair('ES256');
    const publicJwk = await exportJWK(publicKey);
    const fetchMock = jest.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          keys: [{ ...publicJwk, kid: 'module-test-key', alg: 'ES256' }],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    try {
      const { module } = await createModule(projectUrl);
      try {
        await module.init();
        const service = module.get(AuthConsumer).tokens;
        const sign = (issuer: string) =>
          new SignJWT({
            session_id: '22222222-2222-4222-8222-222222222222',
            role: 'authenticated',
            is_anonymous: false,
          })
            .setProtectedHeader({ alg: 'ES256', kid: 'module-test-key' })
            .setIssuer(issuer)
            .setAudience('authenticated')
            .setSubject('11111111-1111-4111-8111-111111111111')
            .setIssuedAt()
            .setExpirationTime('5m')
            .sign(privateKey);

        await expect(
          service.verify(await sign(`${projectUrl}/auth/v1`)),
        ).resolves.toMatchObject({
          sub: '11111111-1111-4111-8111-111111111111',
        });
        expect(fetchMock).toHaveBeenCalledWith(
          `${projectUrl}/auth/v1/.well-known/jwks.json`,
          expect.objectContaining({ method: 'GET' }),
        );

        await expect(
          service.verify(
            await sign('https://foreignproject.supabase.co/auth/v1'),
          ),
        ).rejects.toBeInstanceOf(errors.JWTClaimValidationFailed);
        expect(fetchMock).toHaveBeenCalledTimes(1);
      } finally {
        await module.close();
      }
    } finally {
      fetchMock.mockRestore();
    }
  });
});

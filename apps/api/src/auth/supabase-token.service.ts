import { Injectable } from '@nestjs/common';
import { createRemoteJWKSet, jwtVerify, JWTVerifyGetKey } from 'jose';
import {
  SupabaseTokenClaims,
  supabaseTokenSchema,
} from './supabase-token.schema.js';

@Injectable()
export class SupabaseTokenService {
  private readonly issuer: string;
  private readonly keySet: JWTVerifyGetKey;

  constructor(supabaseUrl: string, keySet?: JWTVerifyGetKey) {
    this.issuer = `${supabaseUrl}/auth/v1`;

    this.keySet =
      keySet ??
      createRemoteJWKSet(new URL(`${this.issuer}/.well-known/jwks.json`), {
        timeoutDuration: 5000,
      });
  }

  async verify(token: string): Promise<SupabaseTokenClaims> {
    const { payload } = await jwtVerify(token, this.keySet, {
      issuer: this.issuer,
      audience: 'authenticated',
      algorithms: ['ES256'],
      requiredClaims: ['sub', 'exp', 'iat'],
    });

    return supabaseTokenSchema.parse(payload);
  }
}

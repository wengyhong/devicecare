import {
  CanActivate,
  ExecutionContext,
  Injectable,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { SupabaseTokenService } from './supabase-token.service.js';
import { StaffAccessService } from './staff-access.service.js';
import { StaffRequest } from './staff-request.js';
import { readBearerToken } from './read-bearer-token.js';
import { SupabaseTokenClaims } from './supabase-token.schema.js';
import { ZodError } from 'zod';
import { errors } from 'jose';

@Injectable()
export class StaffAuthGuard implements CanActivate {
  constructor(
    private readonly tokens: SupabaseTokenService,
    private readonly staffAccess: StaffAccessService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<StaffRequest>();
    const token = readBearerToken(request.headers.authorization);
    let result: SupabaseTokenClaims;
    try {
      result = await this.tokens.verify(token);
    } catch (error: unknown) {
      const invalidTokenCodes = [
        'ERR_JWT_EXPIRED',
        'ERR_JWT_CLAIM_VALIDATION_FAILED',
        'ERR_JWT_INVALID',
        'ERR_JWS_INVALID',
        'ERR_JWS_SIGNATURE_VERIFICATION_FAILED',
        'ERR_JOSE_ALG_NOT_ALLOWED',
        'ERR_JOSE_NOT_SUPPORTED',
        'ERR_JWKS_NO_MATCHING_KEY',
      ];

      if (
        error instanceof ZodError ||
        (error instanceof errors.JOSEError &&
          invalidTokenCodes.includes(error.code))
      ) {
        throw new UnauthorizedException('Invalid or expired access token');
      }
      throw new ServiceUnavailableException(
        'Authentication is temporarily unavailable',
      );
    }

    const access = await this.staffAccess.resolve(result.sub);

    request.staff = access;

    return true;
  }
}

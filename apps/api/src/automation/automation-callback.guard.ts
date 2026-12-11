import {
  CanActivate,
  ExecutionContext,
  Inject,
  Injectable,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { AUTOMATION_CALLBACK_SECRET } from './automation-policy.js';
import { readBearerToken } from '../auth/read-bearer-token.js';
import { timingSafeEqual } from 'node:crypto';
import type { Request } from 'express';
@Injectable()
export class AutomationGuard implements CanActivate {
  constructor(
    @Inject(AUTOMATION_CALLBACK_SECRET)
    private readonly callbackSecret: string | null,
  ) {}

  canActivate(context: ExecutionContext): boolean {
    if (!this.callbackSecret) {
      throw new ServiceUnavailableException(
        'Automation callbacks are not configured',
      );
    }

    const request = context.switchToHttp().getRequest<Request>();

    const token = readBearerToken(request.headers.authorization);

    const supplied = Buffer.from(token, 'utf8');
    const expected = Buffer.from(this.callbackSecret, 'utf8');

    if (
      supplied.length !== expected.length ||
      !timingSafeEqual(supplied, expected)
    ) {
      throw new UnauthorizedException('Invalid automation callback credential');
    }

    return true;
  }
}

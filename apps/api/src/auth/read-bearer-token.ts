import { UnauthorizedException } from '@nestjs/common';

export function readBearerToken(authorization: string | undefined): string {
  const match = authorization?.match(/^Bearer[ \t]+(\S+)$/i);

  if (!match) {
    throw new UnauthorizedException('A bearer token is required');
  }
  return match[1];
}

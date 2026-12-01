import { describe, expect, it } from '@jest/globals';
import { UnauthorizedException } from '@nestjs/common';
import { readBearerToken } from '../src/auth/read-bearer-token.js';

describe('readBearerToken', () => {
  it.each([
    ['Bearer abc123', 'abc123'],
    ['bearer abc123', 'abc123'],
    ['Bearer\tabc123', 'abc123'],
  ])('extracts the token from %j', (header, token) => {
    expect(readBearerToken(header)).toBe(token);
  });

  it.each([undefined, '', 'Basic abc123', 'Bearer ', 'Bearer abc123 extra'])(
    'rejects invalid header %j',
    (header) => {
      expect(() => readBearerToken(header)).toThrow(UnauthorizedException);
    },
  );
});

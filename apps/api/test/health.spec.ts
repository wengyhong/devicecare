import { afterAll, beforeAll, describe, expect, it } from '@jest/globals';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { readEnvironment } from '../src/config.js';

describe('Foundation API', () => {
  let app: INestApplication;
  beforeAll(async () => {
    app = await createApp(readEnvironment({ NODE_ENV: 'test' }));
    await app.init();
  });
  afterAll(async () => {
    await app.close();
  });

  it('serves an honest liveness response without claiming database readiness', async () => {
    const response = await request(app.getHttpServer())
      .get('/api/health')
      .expect(200);
    expect(response.body).toMatchObject({
      status: 'ok',
      service: 'devicecare-api',
      checks: { database: 'not_checked' },
    });
    expect(Number.isNaN(Date.parse(response.body.timestamp))).toBe(false);
  });

  it('allows the configured frontend origin', async () => {
    const response = await request(app.getHttpServer())
      .get('/api/health')
      .set('Origin', 'http://127.0.0.1:5173');
    expect(response.headers['access-control-allow-origin']).toBe(
      'http://127.0.0.1:5173',
    );
  });

  it.each([
    { method: 'POST', path: '/api/devices' },
    {
      method: 'PATCH',
      path: '/api/claims/11111111-1111-4111-8111-111111111111/assessor',
    },
  ])(
    'allows a $method preflight from the configured frontend origin',
    async ({ method, path }) => {
      const response = await request(app.getHttpServer())
        .options(path)
        .set('Origin', 'http://127.0.0.1:5173')
        .set('Access-Control-Request-Method', method)
        .set('Access-Control-Request-Headers', 'content-type,authorization')
        .expect(204);

      expect(response.headers['access-control-allow-origin']).toBe(
        'http://127.0.0.1:5173',
      );
      expect(
        response.headers['access-control-allow-methods']
          .split(',')
          .map((method: string) => method.trim()),
      ).toContain(method);
      expect(
        response.headers['access-control-allow-headers']
          .toLowerCase()
          .split(',')
          .map((header: string) => header.trim()),
      ).toEqual(expect.arrayContaining(['content-type', 'authorization']));
    },
  );

  it.each([
    { method: 'POST', path: '/api/devices' },
    {
      method: 'PATCH',
      path: '/api/claims/11111111-1111-4111-8111-111111111111/assessor',
    },
  ])(
    'does not grant $method preflight access to another origin',
    async ({ method, path }) => {
      const otherOrigin = 'http://127.0.0.1:5175';
      const response = await request(app.getHttpServer())
        .options(path)
        .set('Origin', otherOrigin)
        .set('Access-Control-Request-Method', method)
        .set('Access-Control-Request-Headers', 'content-type,authorization')
        .expect(204);

      // A fixed-origin CORS policy returns the configured origin, not the caller's.
      // The browser rejects the mismatch; this is not an HTTP authentication error.
      expect(response.headers['access-control-allow-origin']).toBe(
        'http://127.0.0.1:5173',
      );
      expect(response.headers['access-control-allow-origin']).not.toBe(
        otherOrigin,
      );
    },
  );

  it('returns 404 for undefined business routes', async () => {
    await request(app.getHttpServer()).get('/api/claims').expect(404);
  });

  it.each([
    { PORT: 'invalid' },
    { PORT: '0' },
    { NODE_ENV: 'prod' },
    { WEB_ORIGIN: 'file:///tmp' },
  ])('rejects invalid environment %j', (input) => {
    expect(() => readEnvironment(input)).toThrow(
      'Invalid environment configuration',
    );
  });
});

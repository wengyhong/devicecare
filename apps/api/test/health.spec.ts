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
      checks: { database: 'not_configured' },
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

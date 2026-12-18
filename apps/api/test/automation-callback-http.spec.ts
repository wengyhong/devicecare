import 'reflect-metadata';
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  jest,
} from '@jest/globals';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../src/app.module.js';
import { PrismaService } from '../src/database/prisma.service.js';
import { NotificationPreviewService } from '../src/automation/notification-preview.service.js';

describe('Automation callback HTTP boundary through AppModule', () => {
  const secret = 'a'.repeat(64); // Fictional test credential only.
  const eventId = '11111111-1111-4111-8111-111111111111';
  const confirmation = {
    eventId,
    status: 'processed' as const,
    notificationId: '22222222-2222-4222-8222-222222222222',
  };
  const processSubmission =
    jest.fn<NotificationPreviewService['processSubmission']>();
  const processAssessmentOverdue =
    jest.fn<NotificationPreviewService['processAssessmentOverdue']>();
  const processDecisionRecorded =
    jest.fn<NotificationPreviewService['processDecisionRecorded']>();
  const prepareStaffEmail =
    jest.fn<NotificationPreviewService['prepareStaffEmail']>();
  const path = '/api/internal/automation/claim-submitted';
  const overduePath = '/api/internal/automation/assessment-overdue';
  let app: INestApplication | undefined;

  async function start(callbackSecret: string | null = secret) {
    const module = await Test.createTestingModule({
      imports: [
        AppModule.register(
          'postgresql://127.0.0.1:55433/devicecare_test',
          'https://exampleproject.supabase.co',
          14,
          undefined,
          undefined,
          48,
          callbackSecret ?? undefined,
        ),
      ],
    })
      .overrideProvider(PrismaService)
      .useValue({})
      .overrideProvider(NotificationPreviewService)
      .useValue({
        processSubmission,
        processAssessmentOverdue,
        processDecisionRecorded,
        prepareStaffEmail,
      })
      .compile();
    app = module.createNestApplication({ logger: false });
    app.setGlobalPrefix('api');
    await app.init();
  }

  beforeEach(() => {
    app = undefined;
    processSubmission.mockReset().mockResolvedValue(confirmation);
    processAssessmentOverdue.mockReset().mockResolvedValue(confirmation);
    processDecisionRecorded.mockReset().mockResolvedValue(confirmation);
    prepareStaffEmail.mockReset().mockResolvedValue({
      confirmation,
      email: {
        audience: 'support',
        storeId: eventId,
        subject: 'Fictional decision',
        text: 'Fictional notification',
        claimPath: `/claims/${eventId}`,
      },
    });
  });
  afterEach(async () => {
    await app?.close();
  });

  describe.each(['decision-recorded', 'staff-email'])(
    '%s endpoint',
    (route) => {
      const url = `/api/internal/automation/${route}`;
      const handler = () =>
        route === 'staff-email' ? prepareStaffEmail : processDecisionRecorded;
      it('uses the authenticated callback and only the stored event ID', async () => {
        await start();
        const response = await request(app!.getHttpServer())
          .post(url)
          .set('Authorization', `Bearer ${secret}`)
          .send({ eventId })
          .expect(200);
        expect(handler()).toHaveBeenCalledWith(eventId);
        expect(response.body).toEqual(
          route === 'staff-email'
            ? await prepareStaffEmail.mock.results[0]!.value
            : confirmation,
        );
      });
      it.each([undefined, 'Bearer wrong-secret'])(
        'rejects missing or incorrect authentication: %s',
        async (authorization) => {
          await start();
          const req = request(app!.getHttpServer()).post(url);
          if (authorization) req.set('Authorization', authorization);
          await req.send({ eventId }).expect(401);
          expect(handler()).not.toHaveBeenCalled();
        },
      );
      it('returns 503 when callbacks are disabled', async () => {
        await start(null);
        await request(app!.getHttpServer())
          .post(url)
          .set('Authorization', `Bearer ${secret}`)
          .send({ eventId })
          .expect(503);
        expect(handler()).not.toHaveBeenCalled();
      });
      it.each([
        {},
        { eventId: 'invalid' },
        { eventId, to: 'attacker@example.com' },
        { eventId, outcome: 'REPAIR' },
      ])('rejects invalid or browser-supplied email data %#', async (body) => {
        await start();
        await request(app!.getHttpServer())
          .post(url)
          .set('Authorization', `Bearer ${secret}`)
          .send(body)
          .expect(400);
        expect(handler()).not.toHaveBeenCalled();
      });
    },
  );

  it('returns the overdue preview confirmation and calls the overdue service with only the event ID', async () => {
    await start();
    const response = await request(app!.getHttpServer())
      .post(overduePath)
      .set('Authorization', `Bearer ${secret}`)
      .send({ eventId })
      .expect(200);
    expect(response.body).toEqual(confirmation);
    expect(processAssessmentOverdue).toHaveBeenCalledTimes(1);
    expect(processAssessmentOverdue).toHaveBeenCalledWith(eventId);
    expect(processSubmission).not.toHaveBeenCalled();
  });

  it('rejects an incorrect workflow credential before invoking the overdue service', async () => {
    await start();
    await request(app!.getHttpServer())
      .post(overduePath)
      .set('Authorization', `Bearer ${'b'.repeat(64)}`)
      .send({ eventId })
      .expect(401);
    expect(processAssessmentOverdue).not.toHaveBeenCalled();
  });

  it.each([
    { eventId: 'invalid' },
    { eventId, deadlineAt: '2026-12-15T00:00:00Z' },
  ])('rejects invalid or over-specified overdue requests %#', async (body) => {
    await start();
    await request(app!.getHttpServer())
      .post(overduePath)
      .set('Authorization', `Bearer ${secret}`)
      .send(body)
      .expect(400);
    expect(processAssessmentOverdue).not.toHaveBeenCalled();
  });

  it('preserves a 404 when the overdue event is missing', async () => {
    await start();
    processAssessmentOverdue.mockRejectedValue(
      new NotFoundException('Automation event not found'),
    );
    const response = await request(app!.getHttpServer())
      .post(overduePath)
      .set('Authorization', `Bearer ${secret}`)
      .send({ eventId })
      .expect(404);
    expect(response.body).not.toHaveProperty('notificationId');
  });

  it('returns 200 and the service confirmation after authenticating and validating the event reference', async () => {
    await start();
    const response = await request(app!.getHttpServer())
      .post(path)
      .set('Authorization', `Bearer ${secret}`)
      .send({ eventId })
      .expect(200);
    expect(response.body).toEqual(confirmation);
    expect(processSubmission).toHaveBeenCalledTimes(1);
    expect(processSubmission).toHaveBeenCalledWith(eventId);
  });

  it('preserves HTTP 200 for repeated delivery confirmations', async () => {
    await start();
    const client = request(app!.getHttpServer());
    const first = await client
      .post(path)
      .set('Authorization', `Bearer ${secret}`)
      .send({ eventId })
      .expect(200);
    const second = await client
      .post(path)
      .set('Authorization', `Bearer ${secret}`)
      .send({ eventId })
      .expect(200);
    expect(second.body).toEqual(first.body);
  });

  it('runs the guard before body validation, rejecting an unauthenticated malformed request', async () => {
    await start();
    await request(app!.getHttpServer()).post(path).send({}).expect(401);
    expect(processSubmission).not.toHaveBeenCalled();
  });

  it.each([
    'b'.repeat(64),
    'fictional-short-token',
    'eyJhbGciOiJFUzI1NiJ9.fictional-admin-session.fictional-signature',
  ])(
    'rejects an incorrect callback credential or staff token; case %#',
    async (token) => {
      await start();
      await request(app!.getHttpServer())
        .post(path)
        .set('Authorization', `Bearer ${token}`)
        .send({ eventId })
        .expect(401);
      expect(processSubmission).not.toHaveBeenCalled();
    },
  );

  it('returns 503 and never processes an event when callbacks are disabled', async () => {
    await start(null);
    await request(app!.getHttpServer())
      .post(path)
      .set('Authorization', `Bearer ${secret}`)
      .send({ eventId })
      .expect(503);
    expect(processSubmission).not.toHaveBeenCalled();
  });

  it.each([
    {},
    { eventId: 'invalid' },
    { eventId: null },
    { eventId: 123 },
    { eventId, claimId: '33333333-3333-4333-8333-333333333333' },
    { eventId, storeId: '44444444-4444-4444-8444-444444444444' },
    { eventId, role: 'ADMIN' },
    { eventId, body: 'Fictional replacement content' },
    { eventId, title: 'Fictional replacement title' },
  ])(
    'rejects invalid or over-specified callback body %# before calling the service',
    async (body) => {
      await start();
      const response = await request(app!.getHttpServer())
        .post(path)
        .set('Authorization', `Bearer ${secret}`)
        .send(body)
        .expect(400);
      expect(response.body.message).toBe('Request validation failed');
      expect(processSubmission).not.toHaveBeenCalled();
    },
  );

  it.each([
    {
      failure: new NotFoundException('Automation event not found'),
      status: 404,
      message: 'Automation event not found',
    },
    {
      failure: new BadRequestException('Invalid automation event'),
      status: 400,
      message: 'Invalid automation event',
    },
  ])(
    'preserves service status $status without returning a processed confirmation',
    async ({ failure, status, message }) => {
      await start();
      processSubmission.mockRejectedValue(failure);
      const response = await request(app!.getHttpServer())
        .post(path)
        .set('Authorization', `Bearer ${secret}`)
        .send({ eventId })
        .expect(status);
      expect(response.body.message).toBe(message);
      expect(response.body).not.toHaveProperty('notificationId');
    },
  );

  it('returns a generic 500 for unexpected service failures', async () => {
    await start();
    processSubmission.mockRejectedValue(new Error('Private database details'));
    const response = await request(app!.getHttpServer())
      .post(path)
      .set('Authorization', `Bearer ${secret}`)
      .send({ eventId })
      .expect(500);
    expect(response.body).toEqual({
      statusCode: 500,
      message: 'Internal server error',
    });
  });
});

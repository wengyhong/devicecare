import 'reflect-metadata';
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  jest,
} from '@jest/globals';
import {
  ConflictException,
  ForbiddenException,
  NotFoundException,
  ServiceUnavailableException,
  UnsupportedMediaTypeException,
} from '@nestjs/common';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { ZodError } from 'zod';
import { AppModule } from '../src/app.module.js';
import { AttachmentService } from '../src/attachments/attachment.service.js';
import { MAX_ATTACHMENT_BYTES } from '../src/attachments/attachment-policy.js';
import { SupabaseTokenService } from '../src/auth/supabase-token.service.js';
import { StaffAccessService } from '../src/auth/staff-access.service.js';
import { PrismaService } from '../src/database/prisma.service.js';
import { AttachmentStatus, StaffRole } from '../src/generated/prisma/enums.js';

describe('Attachment HTTP routes', () => {
  const claimId = '11111111-1111-4111-8111-111111111111';
  const url = `/api/claims/${claimId}/attachments`;
  const staff = {
    staffId: '22222222-2222-4222-8222-222222222222',
    role: StaffRole.STORE_STAFF,
    storeIds: ['33333333-3333-4333-8333-333333333333'],
  };
  const claims = {
    sub: '44444444-4444-4444-8444-444444444444',
    session_id: '55555555-5555-4555-8555-555555555555',
    role: 'authenticated' as const,
    is_anonymous: false as const,
    exp: 2_000_000_000,
    iat: 1_900_000_000,
  };
  const photo = Buffer.from('fictional photo bytes');
  const saved = {
    id: '66666666-6666-4666-8666-666666666666',
    claimId,
    uploadedById: staff.staffId,
    bucket: 'fictional-private-photos',
    objectPath: 'claims/fictional/private.png',
    mimeType: 'image/png',
    sizeBytes: photo.length,
    status: AttachmentStatus.AVAILABLE,
    createdAt: new Date('2026-12-08T04:00:00Z'),
    updatedAt: new Date('2026-12-08T04:00:01Z'),
    availableAt: new Date('2026-12-08T04:00:01Z'),
  };
  const verify = jest.fn<SupabaseTokenService['verify']>();
  const resolve = jest.fn<StaffAccessService['resolve']>();
  const upload = jest.fn<AttachmentService['upload']>();
  const access = jest.fn<AttachmentService['createPhotoAccessUrl']>();
  const list = jest.fn<AttachmentService['listClaimAttachments']>();
  let app: INestApplication;

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      imports: [
        AppModule.register(
          'postgresql://127.0.0.1:55433/devicecare_test',
          'https://exampleproject.supabase.co',
          14,
        ),
      ],
    })
      .overrideProvider(PrismaService)
      .useValue({})
      .overrideProvider(SupabaseTokenService)
      .useValue({ verify })
      .overrideProvider(StaffAccessService)
      .useValue({ resolve })
      .overrideProvider(AttachmentService)
      .useValue({
        upload,
        createPhotoAccessUrl: access,
        listClaimAttachments: list,
      })
      .compile();
    app = module.createNestApplication({ logger: false });
    app.setGlobalPrefix('api');
    await app.init();
  });

  beforeEach(() => {
    verify.mockReset().mockResolvedValue(claims);
    resolve.mockReset().mockResolvedValue(staff);
    upload.mockReset().mockResolvedValue(saved);
    list.mockReset().mockResolvedValue([saved]);
    access.mockReset().mockResolvedValue({
      url: 'https://example.invalid/fictional-photo?token=fictional',
      expiresInSeconds: 60,
    });
  });

  afterAll(async () => {
    await app?.close();
  });

  describe('Attachment lists', () => {
    it('returns only public metadata with UTC timestamps and delegates verified staff', async () => {
      const response = await request(app.getHttpServer())
        .get(url)
        .set('Authorization', 'Bearer fictional-token')
        .expect(200);
      expect(response.body).toEqual([
        {
          id: saved.id,
          mimeType: saved.mimeType,
          sizeBytes: saved.sizeBytes,
          createdAt: '2026-12-08T04:00:00.000Z',
        },
      ]);
      expect(list).toHaveBeenCalledTimes(1);
      expect(list).toHaveBeenCalledWith(claimId, staff);
      expect(access).not.toHaveBeenCalled();
      expect(upload).not.toHaveBeenCalled();
    });

    it('returns an empty array for a permitted claim with no photos', async () => {
      list.mockResolvedValue([]);
      const response = await request(app.getHttpServer())
        .get(url)
        .set('Authorization', 'Bearer fictional-token')
        .expect(200);
      expect(response.body).toEqual([]);
    });

    it('rejects missing authentication before listing', async () => {
      await request(app.getHttpServer()).get(url).expect(401);
      expect(list).not.toHaveBeenCalled();
      expect(verify).not.toHaveBeenCalled();
    });

    it('rejects invalid tokens before staff lookup or listing', async () => {
      verify.mockRejectedValue(new ZodError([]));
      await request(app.getHttpServer())
        .get(url)
        .set('Authorization', 'Bearer invalid')
        .expect(401);
      expect(resolve).not.toHaveBeenCalled();
      expect(list).not.toHaveBeenCalled();
    });

    it('rejects accounts without active staff access', async () => {
      resolve.mockRejectedValue(
        new ForbiddenException('Staff access is not enabled'),
      );
      await request(app.getHttpServer())
        .get(url)
        .set('Authorization', 'Bearer fictional-token')
        .expect(403);
      expect(list).not.toHaveBeenCalled();
    });

    it('rejects invalid claim UUIDs before listing', async () => {
      await request(app.getHttpServer())
        .get('/api/claims/invalid/attachments')
        .set('Authorization', 'Bearer fictional-token')
        .expect(400);
      expect(list).not.toHaveBeenCalled();
    });

    it.each([
      new ForbiddenException(),
      new NotFoundException('Claim not found'),
      new ServiceUnavailableException(),
    ])('preserves service failure: %s', async (failure) => {
      list.mockRejectedValue(failure);
      await request(app.getHttpServer())
        .get(url)
        .set('Authorization', 'Bearer fictional-token')
        .expect(failure.getStatus());
      expect(list).toHaveBeenCalledTimes(1);
    });
  });

  describe('Photo access URLs', () => {
    const accessPath = `${url}/${saved.id}/access-url`;

    it('returns the service result with no-store and passes verified staff and both IDs', async () => {
      const response = await request(app.getHttpServer())
        .get(accessPath)
        .set('Authorization', 'Bearer fictional-token')
        .expect(200);
      expect(response.headers['cache-control']).toBe('no-store');
      expect(response.body).toEqual({
        url: 'https://example.invalid/fictional-photo?token=fictional',
        expiresInSeconds: 60,
      });
      expect(verify).toHaveBeenCalledWith('fictional-token');
      expect(resolve).toHaveBeenCalledWith(claims.sub);
      expect(access).toHaveBeenCalledTimes(1);
      expect(access).toHaveBeenCalledWith(claimId, saved.id, staff);
      expect(upload).not.toHaveBeenCalled();
    });

    it('rejects missing authentication before calling the service', async () => {
      await request(app.getHttpServer()).get(accessPath).expect(401);
      expect(verify).not.toHaveBeenCalled();
      expect(access).not.toHaveBeenCalled();
    });

    it('rejects invalid tokens before staff lookup or URL creation', async () => {
      verify.mockRejectedValue(new ZodError([]));
      await request(app.getHttpServer())
        .get(accessPath)
        .set('Authorization', 'Bearer invalid')
        .expect(401);
      expect(resolve).not.toHaveBeenCalled();
      expect(access).not.toHaveBeenCalled();
    });

    it('rejects accounts without active staff access', async () => {
      resolve.mockRejectedValue(
        new ForbiddenException('Staff access is not enabled'),
      );
      await request(app.getHttpServer())
        .get(accessPath)
        .set('Authorization', 'Bearer fictional-token')
        .expect(403);
      expect(access).not.toHaveBeenCalled();
    });

    it.each([
      `/api/claims/invalid/attachments/${saved.id}/access-url`,
      `${url}/invalid/access-url`,
    ])('rejects invalid UUIDs: %s', async (path) => {
      await request(app.getHttpServer())
        .get(path)
        .set('Authorization', 'Bearer fictional-token')
        .expect(400);
      expect(access).not.toHaveBeenCalled();
    });

    it.each([
      new ForbiddenException(),
      new NotFoundException('Attachment not found'),
      new ServiceUnavailableException('Unable to create photo access URL'),
    ])(
      'preserves service errors without returning a URL: %s',
      async (failure) => {
        access.mockRejectedValue(failure);
        const response = await request(app.getHttpServer())
          .get(accessPath)
          .set('Authorization', 'Bearer fictional-token')
          .expect(failure.getStatus());
        expect(response.body).not.toHaveProperty('url');
        expect(access).toHaveBeenCalledTimes(1);
      },
    );
  });

  it('uses the registered route, real guard, multipart parser, and safe response mapping', async () => {
    const response = await request(app.getHttpServer())
      .post(url)
      .set('Authorization', 'Bearer fictional-token')
      .attach('file', photo, {
        filename: 'untrusted.exe',
        contentType: 'application/octet-stream',
      })
      .expect(201);
    expect(verify).toHaveBeenCalledWith('fictional-token');
    expect(resolve).toHaveBeenCalledWith(claims.sub);
    expect(upload).toHaveBeenCalledTimes(1);
    expect(upload).toHaveBeenCalledWith(claimId, staff, photo);
    expect(response.body).toEqual({
      id: saved.id,
      claimId,
      mimeType: 'image/png',
      sizeBytes: photo.length,
      createdAt: '2026-12-08T04:00:00.000Z',
    });
  });

  it('rejects unauthenticated requests before UUID validation or upload processing', async () => {
    await request(app.getHttpServer())
      .post('/api/claims/invalid/attachments')
      .expect(401);
    expect(verify).not.toHaveBeenCalled();
    expect(upload).not.toHaveBeenCalled();
  });

  it('rejects invalid tokens before staff lookup', async () => {
    verify.mockRejectedValue(new ZodError([]));
    await request(app.getHttpServer())
      .post(url)
      .set('Authorization', 'Bearer invalid')
      .expect(401);
    expect(resolve).not.toHaveBeenCalled();
    expect(upload).not.toHaveBeenCalled();
  });

  it('rejects accounts without active staff access', async () => {
    resolve.mockRejectedValue(
      new ForbiddenException('Staff access is not enabled'),
    );
    await request(app.getHttpServer())
      .post(url)
      .set('Authorization', 'Bearer fictional-token')
      .expect(403);
    expect(upload).not.toHaveBeenCalled();
  });

  it('rejects an invalid claim UUID before the service call', async () => {
    await request(app.getHttpServer())
      .post('/api/claims/invalid/attachments')
      .set('Authorization', 'Bearer fictional-token')
      .attach('file', photo, 'photo.png')
      .expect(400);
    expect(upload).not.toHaveBeenCalled();
  });

  it('rejects a request without a photo', async () => {
    const response = await request(app.getHttpServer())
      .post(url)
      .set('Authorization', 'Bearer fictional-token')
      .send({})
      .expect(400);
    expect(response.body.message).toBe('A photo is required');
    expect(upload).not.toHaveBeenCalled();
  });

  it('rejects an unexpected file field', async () => {
    await request(app.getHttpServer())
      .post(url)
      .set('Authorization', 'Bearer fictional-token')
      .attach('photo', photo, 'photo.png')
      .expect(400);
    expect(upload).not.toHaveBeenCalled();
  });

  it('rejects multiple files', async () => {
    await request(app.getHttpServer())
      .post(url)
      .set('Authorization', 'Bearer fictional-token')
      .attach('file', photo, 'one.png')
      .attach('file', photo, 'two.png')
      .expect(400);
    expect(upload).not.toHaveBeenCalled();
  });

  it('rejects text fields accompanying the photo', async () => {
    await request(app.getHttpServer())
      .post(url)
      .set('Authorization', 'Bearer fictional-token')
      .field('staffId', 'untrusted')
      .attach('file', photo, 'photo.png')
      .expect(400);
    expect(upload).not.toHaveBeenCalled();
  });

  it.each([MAX_ATTACHMENT_BYTES - 1, MAX_ATTACHMENT_BYTES])(
    'accepts the parser size boundary of %i bytes',
    async (size) => {
      const bytes = Buffer.alloc(size, 1);
      await request(app.getHttpServer())
        .post(url)
        .set('Authorization', 'Bearer fictional-token')
        .attach('file', bytes, 'photo.png')
        .expect(201);
      expect(upload).toHaveBeenCalledTimes(1);
      expect(upload.mock.calls[0]?.[2]).toEqual(bytes);
    },
  );

  it('rejects a file one byte above the limit without calling the service', async () => {
    await request(app.getHttpServer())
      .post(url)
      .set('Authorization', 'Bearer fictional-token')
      .attach('file', Buffer.alloc(MAX_ATTACHMENT_BYTES + 1, 1), 'photo.png')
      .expect(413);
    expect(upload).not.toHaveBeenCalled();
  });

  it.each([
    new ForbiddenException(),
    new NotFoundException(),
    new ConflictException(),
    new UnsupportedMediaTypeException(),
    new ServiceUnavailableException(),
  ])('preserves service HTTP failure: %s', async (failure) => {
    upload.mockRejectedValue(failure);
    await request(app.getHttpServer())
      .post(url)
      .set('Authorization', 'Bearer fictional-token')
      .attach('file', photo, 'photo.png')
      .expect(failure.getStatus());
    expect(upload).toHaveBeenCalledTimes(1);
  });
});

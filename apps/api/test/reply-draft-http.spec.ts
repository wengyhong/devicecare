import 'reflect-metadata';
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  jest,
} from '@jest/globals';
import { BadGatewayException } from '@nestjs/common';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { errors } from 'jose';
import { AppModule } from '../src/app.module.js';
import { SupabaseTokenService } from '../src/auth/supabase-token.service.js';
import { PrismaService } from '../src/database/prisma.service.js';
import { REPLY_DRAFT_GENERATOR } from '../src/ai/reply-draft-generator.js';
import type { ReplyDraftGenerator } from '../src/ai/reply-draft-generator.js';
import { MockReplyDraftGenerator } from '../src/ai/mock-reply-draft-generator.js';
import {
  ClaimStatus,
  ClaimType,
  ReplyDraftReviewStatus,
  StaffRole,
} from '../src/generated/prisma/enums.js';

describe('Reply-draft generation HTTP through AppModule', () => {
  const claimId = '11111111-1111-4111-8111-111111111111';
  const staffId = '22222222-2222-4222-8222-222222222222';
  const storeId = '33333333-3333-4333-8333-333333333333';
  const profile = {
    id: staffId,
    role: StaffRole.SUPPORT_STAFF as StaffRole,
    isActive: true,
    assignments: [{ storeId }],
  };
  const context = {
    id: claimId,
    version: 1,
    type: ClaimType.WARRANTY,
    status: ClaimStatus.SUBMITTED,
    assessment: null,
    decision: null,
    history: [],
  };
  const findStaff =
    jest.fn<(query: unknown) => Promise<typeof profile | null>>();
  const findClaim =
    jest.fn<(query: unknown) => Promise<typeof context | null>>();
  const findCurrentClaim =
    jest.fn<(query: unknown) => Promise<{ version: number } | null>>();
  const verify = jest.fn<SupabaseTokenService['verify']>();
  const generate = jest.fn<ReplyDraftGenerator['generate']>();
  const mock = new MockReplyDraftGenerator();
  const saved = {
    id: '44444444-4444-4444-8444-444444444444',
    claimId,
    generatedById: staffId,
    claimVersion: 1,
    version: 1,
    subject: 'Update on your DeviceCare claim',
    body: 'Your claim has been submitted and is awaiting assessment.',
    references: [{ source: 'claim', field: 'status' }],
    mode: 'mock',
    providerModel: null,
    promptVersion: 'reply-draft-v1',
    policyVersion: 'devicecare-sample-v1',
    reviewStatus: ReplyDraftReviewStatus.PENDING_REVIEW,
    reviewedById: null,
    reviewedAt: null,
    createdAt: new Date('2026-12-16T00:00:00.000Z'),
    updatedAt: new Date('2026-12-16T00:00:00.000Z'),
  };
  const save = jest.fn<(query: unknown) => Promise<typeof saved>>();
  const findDrafts = jest.fn<(query: unknown) => Promise<(typeof saved)[]>>();
  const findDraft = jest.fn<(query: unknown) => Promise<typeof saved | null>>();
  const updateDraft = jest.fn<(query: unknown) => Promise<{ count: number }>>();
  const deleteDraft = jest.fn<(query: unknown) => Promise<{ count: number }>>();
  const findDeletion =
    jest.fn<(query: unknown) => Promise<{ id: string } | null>>();
  const recordDeletion = jest.fn<(query: unknown) => Promise<{ id: string }>>();
  type SavedDraft = Omit<
    typeof saved,
    'reviewStatus' | 'reviewedById' | 'reviewedAt'
  > & {
    reviewStatus: ReplyDraftReviewStatus;
    reviewedById: string | null;
    reviewedAt: Date | null;
  };
  const findUpdatedDraft = jest.fn<(query: unknown) => Promise<SavedDraft>>();
  const lock = jest.fn<(...args: unknown[]) => Promise<unknown[]>>();
  const tx = {
    $queryRaw: lock,
    claim: { findFirst: findCurrentClaim },
    replyDraft: {
      create: save,
      findMany: findDrafts,
      findFirst: findDraft,
      updateMany: updateDraft,
      deleteMany: deleteDraft,
      findUniqueOrThrow: findUpdatedDraft,
    },
    replyDraftDeletion: { findFirst: findDeletion, create: recordDeletion },
  };
  const transaction =
    jest.fn<
      (work: (client: typeof tx) => Promise<unknown>) => Promise<unknown>
    >();
  let app: INestApplication | undefined;

  beforeEach(async () => {
    findStaff.mockReset().mockResolvedValue(profile);
    findClaim.mockReset().mockResolvedValue(context);
    findCurrentClaim.mockReset().mockResolvedValue({ version: 1 });
    generate.mockReset().mockImplementation((input) => mock.generate(input));
    save.mockReset().mockResolvedValue(saved);
    findDrafts.mockReset().mockResolvedValue([saved]);
    findDraft
      .mockReset()
      .mockImplementation((query) =>
        Promise.resolve(
          (query as { where: { id: string } }).where.id === saved.id
            ? saved
            : null,
        ),
      );
    updateDraft.mockReset().mockResolvedValue({ count: 1 });
    deleteDraft.mockReset().mockResolvedValue({ count: 1 });
    findDeletion.mockReset().mockResolvedValue(null);
    recordDeletion.mockReset().mockResolvedValue({ id: saved.id });
    findUpdatedDraft.mockReset().mockResolvedValue({
      ...saved,
      subject: 'Edited claim update',
      body: 'Your claim remains awaiting assessment.',
      version: 2,
    });
    lock.mockReset().mockResolvedValue([{ id: claimId }]);
    transaction.mockReset().mockImplementation((work) => work(tx));
    const now = Math.floor(Date.now() / 1000);
    verify.mockReset().mockResolvedValue({
      sub: staffId,
      session_id: storeId,
      role: 'authenticated',
      is_anonymous: false,
      iat: now,
      exp: now + 300,
    });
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
      .useValue({
        staffProfile: { findUnique: findStaff },
        claim: { findFirst: findClaim },
        $transaction: transaction,
      })
      .overrideProvider(SupabaseTokenService)
      .useValue({ verify })
      .overrideProvider(REPLY_DRAFT_GENERATOR)
      .useValue({ generate })
      .compile();
    app = module.createNestApplication({ logger: false });
    app.setGlobalPrefix('api');
    await app.init();
  });

  afterEach(async () => {
    await app?.close();
  });

  const preview = (id = claimId) =>
    request(app!.getHttpServer()).post(
      `/api/claims/${id}/reply-drafts/preview`,
    );

  it('requires authentication before accessing claim data', async () => {
    await preview().expect(401);
    expect(findClaim).not.toHaveBeenCalled();
    expect(generate).not.toHaveBeenCalled();
    expect(transaction).not.toHaveBeenCalled();
  });

  it('rejects an invalid access token', async () => {
    verify.mockRejectedValue(new errors.JWTInvalid('Fictional invalid token'));
    await preview().set('Authorization', 'Bearer fictional-token').expect(401);
    expect(findClaim).not.toHaveBeenCalled();
  });

  it('rejects malformed UUIDs before querying the claim', async () => {
    await preview('invalid')
      .set('Authorization', 'Bearer fictional-token')
      .expect(400);
    expect(findClaim).not.toHaveBeenCalled();
    expect(generate).not.toHaveBeenCalled();
  });

  it('previews without a write and saves only the signed preview with server-owned attribution', async () => {
    const generated = await preview()
      .set('Authorization', 'Bearer fictional-token')
      .send({
        generatedById: 'forged',
        role: 'ADMIN',
        mode: 'gemini',
        reviewStatus: 'REVIEWED',
      })
      .expect(200);
    expect(generated.body).toMatchObject({
      claimId,
      generatedById: staffId,
      mode: 'mock',
      claimVersion: 1,
    });
    expect(generated.body.previewToken).toEqual(expect.any(String));
    expect(transaction).not.toHaveBeenCalled();
    expect(save).not.toHaveBeenCalled();
    const response = await request(app!.getHttpServer())
      .post(`/api/claims/${claimId}/reply-drafts`)
      .set('Authorization', 'Bearer fictional-token')
      .send({ previewToken: generated.body.previewToken })
      .expect(201);
    expect(response.body).toEqual(JSON.parse(JSON.stringify(saved)));
    expect(generate).toHaveBeenCalledTimes(1);
    expect(findCurrentClaim).toHaveBeenCalledWith({
      where: {
        AND: [
          { purchaseRecord: { storeId: { in: [storeId] } } },
          { id: claimId },
        ],
      },
      select: { version: true },
    });
    expect(save).toHaveBeenCalledWith({
      data: expect.objectContaining({
        id: generated.body.id,
        generatedById: staffId,
        claimId,
        claimVersion: 1,
        mode: 'mock',
        providerModel: null,
      }),
    });
    expect(save.mock.calls[0][0]).not.toHaveProperty('data.reviewStatus');
  });

  it.each([
    {},
    { previewToken: '' },
    { previewToken: 'x', generatedById: staffId },
    { previewToken: 'x'.repeat(65537) },
  ])('rejects invalid save input %j', async (input) => {
    await request(app!.getHttpServer())
      .post(`/api/claims/${claimId}/reply-drafts`)
      .set('Authorization', 'Bearer fictional-token')
      .send(input)
      .expect(400);
    expect(transaction).not.toHaveBeenCalled();
    expect(generate).not.toHaveBeenCalled();
  });

  it('rejects tampering with the preview token', async () => {
    const generated = await preview()
      .set('Authorization', 'Bearer fictional-token')
      .expect(200);
    await request(app!.getHttpServer())
      .post(`/api/claims/${claimId}/reply-drafts`)
      .set('Authorization', 'Bearer fictional-token')
      .send({ previewToken: generated.body.previewToken + '.forged' })
      .expect(400);
    expect(save).not.toHaveBeenCalled();
  });

  it('rechecks permissions at save time', async () => {
    const generated = await preview()
      .set('Authorization', 'Bearer fictional-token')
      .expect(200);
    findStaff.mockResolvedValue({ ...profile, role: StaffRole.STORE_STAFF });
    await request(app!.getHttpServer())
      .post(`/api/claims/${claimId}/reply-drafts`)
      .set('Authorization', 'Bearer fictional-token')
      .send({ previewToken: generated.body.previewToken })
      .expect(403);
    expect(save).not.toHaveBeenCalled();
  });

  it('rechecks claim scope at save time', async () => {
    const generated = await preview()
      .set('Authorization', 'Bearer fictional-token')
      .expect(200);
    findCurrentClaim.mockResolvedValue(null);
    await request(app!.getHttpServer())
      .post(`/api/claims/${claimId}/reply-drafts`)
      .set('Authorization', 'Bearer fictional-token')
      .send({ previewToken: generated.body.previewToken })
      .expect(404);
    expect(save).not.toHaveBeenCalled();
  });

  it('allows Admin without store assignments', async () => {
    findStaff.mockResolvedValue({
      ...profile,
      role: StaffRole.ADMIN,
      assignments: [],
    });
    await preview().set('Authorization', 'Bearer fictional-token').expect(200);
    expect(findClaim).toHaveBeenCalledWith(
      expect.objectContaining({ where: { AND: [{}, { id: claimId }] } }),
    );
  });

  it.each([StaffRole.STORE_STAFF, StaffRole.WAREHOUSE_STAFF])(
    'denies %s before reading facts or generating',
    async (role) => {
      findStaff.mockResolvedValue({ ...profile, role });
      await preview()
        .set('Authorization', 'Bearer fictional-token')
        .expect(403);
      expect(findClaim).not.toHaveBeenCalled();
      expect(generate).not.toHaveBeenCalled();
      expect(save).not.toHaveBeenCalled();
    },
  );

  it('denies inactive staff', async () => {
    findStaff.mockResolvedValue({ ...profile, isActive: false });
    await preview().set('Authorization', 'Bearer fictional-token').expect(403);
    expect(findClaim).not.toHaveBeenCalled();
  });

  it('returns 404 when the scoped lookup finds no claim', async () => {
    findClaim.mockResolvedValue(null);
    await preview().set('Authorization', 'Bearer fictional-token').expect(404);
    expect(generate).not.toHaveBeenCalled();
    expect(save).not.toHaveBeenCalled();
  });

  it('returns 409 without saving when the claim changed', async () => {
    findCurrentClaim.mockResolvedValue({ version: 2 });
    const generated = await preview()
      .set('Authorization', 'Bearer fictional-token')
      .expect(200);
    await request(app!.getHttpServer())
      .post(`/api/claims/${claimId}/reply-drafts`)
      .set('Authorization', 'Bearer fictional-token')
      .send({ previewToken: generated.body.previewToken })
      .expect(409);
    expect(save).not.toHaveBeenCalled();
  });

  it('returns 502 without opening a transaction on provider failure', async () => {
    generate.mockRejectedValue(
      new BadGatewayException(
        'Unable to generate a customer reply. Please try again.',
      ),
    );
    const response = await preview()
      .set('Authorization', 'Bearer fictional-token')
      .expect(502);
    expect(response.body.message).toBe(
      'Unable to generate a customer reply. Please try again.',
    );
    expect(transaction).not.toHaveBeenCalled();
  });

  it('rejects unavailable references before saving', async () => {
    generate.mockResolvedValue({
      subject: 'Fictional update',
      body: 'Fictional reply.',
      references: [{ source: 'claim', field: 'decision.outcome' }],
    });
    await preview().set('Authorization', 'Bearer fictional-token').expect(502);
    expect(transaction).not.toHaveBeenCalled();
  });

  describe('Draft deletion', () => {
    const remove = (id = claimId, draftId = saved.id) =>
      request(app!.getHttpServer()).delete(
        `/api/claims/${id}/reply-drafts/${draftId}`,
      );
    it('requires a verified active session', async () => {
      await remove().send({ expectedVersion: 1 }).expect(401);
      expect(deleteDraft).not.toHaveBeenCalled();
    });
    it.each([
      ['invalid', saved.id],
      [claimId, 'invalid'],
    ])('validates path IDs %s %s', async (id, draftId) => {
      await remove(id, draftId)
        .set('Authorization', 'Bearer fictional-token')
        .send({ expectedVersion: 1 })
        .expect(400);
      expect(transaction).not.toHaveBeenCalled();
    });
    it.each([
      {},
      { expectedVersion: 0 },
      { expectedVersion: '1' },
      { expectedVersion: 1, deletedById: 'forged' },
    ])('validates deletion input %j', async (input) => {
      await remove()
        .set('Authorization', 'Bearer fictional-token')
        .send(input)
        .expect(400);
      expect(transaction).not.toHaveBeenCalled();
    });
    it('deletes using the inspected version and records server-owned deletion metadata', async () => {
      const response = await remove()
        .set('Authorization', 'Bearer fictional-token')
        .send({ expectedVersion: 1 })
        .expect(204);
      expect(response.text).toBe('');
      expect(deleteDraft).toHaveBeenCalledWith({
        where: { id: saved.id, claimId, version: 1 },
      });
      expect(recordDeletion).toHaveBeenCalledWith({
        data: { id: saved.id, claimId, draftVersion: 1, deletedById: staffId },
      });
      expect(generate).not.toHaveBeenCalled();
    });
    it('allows Admin without store assignments', async () => {
      findStaff.mockResolvedValue({
        ...profile,
        role: StaffRole.ADMIN,
        assignments: [],
      });
      await remove()
        .set('Authorization', 'Bearer fictional-token')
        .send({ expectedVersion: 1 })
        .expect(204);
      expect(findCurrentClaim).toHaveBeenCalledWith({
        where: { AND: [{}, { id: claimId }] },
        select: { id: true },
      });
    });
    it.each([StaffRole.STORE_STAFF, StaffRole.WAREHOUSE_STAFF])(
      'denies %s before reading draft data',
      async (role) => {
        findStaff.mockResolvedValue({ ...profile, role });
        await remove()
          .set('Authorization', 'Bearer fictional-token')
          .send({ expectedVersion: 1 })
          .expect(403);
        expect(transaction).not.toHaveBeenCalled();
      },
    );
    it('returns 404 for an inaccessible claim before reading drafts', async () => {
      findCurrentClaim.mockResolvedValue(null);
      await remove()
        .set('Authorization', 'Bearer fictional-token')
        .send({ expectedVersion: 1 })
        .expect(404);
      expect(findDraft).not.toHaveBeenCalled();
      expect(deleteDraft).not.toHaveBeenCalled();
    });
    it('returns 404 for a missing draft', async () => {
      findDraft.mockResolvedValue(null);
      await remove()
        .set('Authorization', 'Bearer fictional-token')
        .send({ expectedVersion: 1 })
        .expect(404);
      expect(recordDeletion).not.toHaveBeenCalled();
    });
    it('rejects a changed draft without recording a deletion', async () => {
      deleteDraft.mockResolvedValue({ count: 0 });
      await remove()
        .set('Authorization', 'Bearer fictional-token')
        .send({ expectedVersion: 1 })
        .expect(409);
      expect(recordDeletion).not.toHaveBeenCalled();
    });
    it('confirms a retry for an already deleted draft', async () => {
      findDraft.mockResolvedValue(null);
      findDeletion.mockResolvedValue({ id: saved.id });
      await remove()
        .set('Authorization', 'Bearer fictional-token')
        .send({ expectedVersion: 1 })
        .expect(204);
      expect(deleteDraft).not.toHaveBeenCalled();
      expect(recordDeletion).not.toHaveBeenCalled();
    });
  });

  describe('Draft editing', () => {
    const input = {
      subject: ' Edited claim update ',
      body: ' Your claim remains awaiting assessment. ',
      references: [{ source: 'claim', field: 'status' }],
      expectedVersion: 1,
    };
    const edit = (id = claimId, draftId = saved.id) =>
      request(app!.getHttpServer()).patch(
        `/api/claims/${id}/reply-drafts/${draftId}`,
      );

    it('requires authentication before processing an edit', async () => {
      await edit().send(input).expect(401);
      expect(findClaim).not.toHaveBeenCalled();
      expect(updateDraft).not.toHaveBeenCalled();
    });

    it.each([
      ['invalid', saved.id],
      [claimId, 'invalid'],
    ])('validates claim and draft UUIDs (%s, %s)', async (id, draftId) => {
      await edit(id, draftId)
        .set('Authorization', 'Bearer fictional-token')
        .send(input)
        .expect(400);
      expect(findClaim).not.toHaveBeenCalled();
    });

    it.each([
      { expectedVersion: 0 },
      { expectedVersion: '1' },
      { subject: ' ' },
      { body: 'B'.repeat(6001) },
      { references: [] },
      { reviewedById: staffId },
      { reviewStatus: 'REVIEWED' },
    ])(
      'rejects invalid or server-owned input before querying (%j)',
      async (invalid) => {
        await edit()
          .set('Authorization', 'Bearer fictional-token')
          .send({ ...input, ...invalid })
          .expect(400);
        expect(findClaim).not.toHaveBeenCalled();
        expect(updateDraft).not.toHaveBeenCalled();
      },
    );

    it('returns 200 with trimmed edited content and uses the loaded draft version', async () => {
      const response = await edit()
        .set('Authorization', 'Bearer fictional-token')
        .send(input)
        .expect(200);
      expect(response.body).toMatchObject({
        id: saved.id,
        subject: 'Edited claim update',
        version: 2,
        reviewStatus: 'PENDING_REVIEW',
        reviewedById: null,
        reviewedAt: null,
      });
      expect(findDraft).toHaveBeenCalledWith({
        where: { id: saved.id, claimId },
      });
      expect(updateDraft).toHaveBeenCalledWith({
        where: { id: saved.id, claimId, version: 1 },
        data: {
          subject: 'Edited claim update',
          body: 'Your claim remains awaiting assessment.',
          references: input.references,
          reviewStatus: 'PENDING_REVIEW',
          reviewedById: null,
          reviewedAt: null,
          version: { increment: 1 },
        },
      });
      expect(generate).not.toHaveBeenCalled();
    });

    it.each([StaffRole.STORE_STAFF, StaffRole.WAREHOUSE_STAFF])(
      'denies editing by %s',
      async (role) => {
        findStaff.mockResolvedValue({ ...profile, role });
        await edit()
          .set('Authorization', 'Bearer fictional-token')
          .send(input)
          .expect(403);
        expect(findClaim).not.toHaveBeenCalled();
        expect(updateDraft).not.toHaveBeenCalled();
      },
    );

    it('returns 404 when the scoped claim is absent', async () => {
      findClaim.mockResolvedValue(null);
      await edit()
        .set('Authorization', 'Bearer fictional-token')
        .send(input)
        .expect(404);
      expect(updateDraft).not.toHaveBeenCalled();
    });

    it('returns 404 when the draft does not belong to the requested claim', async () => {
      findDraft.mockResolvedValue(null);
      await edit()
        .set('Authorization', 'Bearer fictional-token')
        .send(input)
        .expect(404);
      expect(updateDraft).not.toHaveBeenCalled();
    });

    it('returns 409 for conflicting draft edits', async () => {
      updateDraft.mockResolvedValue({ count: 0 });
      const response = await edit()
        .set('Authorization', 'Bearer fictional-token')
        .send(input)
        .expect(409);
      expect(response.body.message).toBe(
        'Reply draft changed. Refresh drafts before editing again.',
      );
      expect(findUpdatedDraft).not.toHaveBeenCalled();
    });

    it('returns 409 for a draft based on an older claim version', async () => {
      findClaim.mockResolvedValue({ ...context, version: 2 });
      findCurrentClaim.mockResolvedValue({ version: 2 });
      await edit()
        .set('Authorization', 'Bearer fictional-token')
        .send(input)
        .expect(409);
      expect(updateDraft).not.toHaveBeenCalled();
    });

    it('returns 400 when an edited reference cites an absent fact', async () => {
      await edit()
        .set('Authorization', 'Bearer fictional-token')
        .send({
          ...input,
          references: [{ source: 'claim', field: 'decision.outcome' }],
        })
        .expect(400);
      expect(transaction).not.toHaveBeenCalled();
      expect(updateDraft).not.toHaveBeenCalled();
    });
  });

  describe('Human draft review', () => {
    const review = (id = claimId, draftId = saved.id) =>
      request(app!.getHttpServer()).post(
        `/api/claims/${id}/reply-drafts/${draftId}/review`,
      );
    const input = { expectedVersion: 1 };

    beforeEach(() => {
      findUpdatedDraft.mockResolvedValue({
        ...saved,
        reviewStatus: ReplyDraftReviewStatus.REVIEWED,
        reviewedById: staffId,
        reviewedAt: new Date('2026-12-16T02:00:00.000Z'),
        version: 2,
      });
    });

    it('requires authentication before accessing the claim or draft', async () => {
      await review().send(input).expect(401);
      expect(transaction).not.toHaveBeenCalled();
      expect(updateDraft).not.toHaveBeenCalled();
    });

    it.each([
      ['invalid', saved.id],
      [claimId, 'invalid'],
    ])('validates both UUIDs (%s, %s)', async (id, draftId) => {
      await review(id, draftId)
        .set('Authorization', 'Bearer fictional-token')
        .send(input)
        .expect(400);
      expect(transaction).not.toHaveBeenCalled();
    });

    it.each([
      {},
      { expectedVersion: 0 },
      { expectedVersion: '1' },
      { ...input, reviewedById: staffId },
      { ...input, reviewedAt: '2026-12-16T00:00:00Z' },
      { ...input, body: 'Unreviewed content' },
      { ...input, reviewStatus: 'REVIEWED' },
    ])('rejects invalid or server-owned review fields (%j)', async (body) => {
      await review()
        .set('Authorization', 'Bearer fictional-token')
        .send(body)
        .expect(400);
      expect(transaction).not.toHaveBeenCalled();
    });

    it('returns 200 and records the verified reviewer for the inspected version', async () => {
      const response = await review()
        .set('Authorization', 'Bearer fictional-token')
        .send(input)
        .expect(200);
      expect(response.body).toMatchObject({
        id: saved.id,
        version: 2,
        reviewStatus: 'REVIEWED',
        reviewedById: staffId,
        reviewedAt: '2026-12-16T02:00:00.000Z',
      });
      expect(updateDraft).toHaveBeenCalledWith({
        where: {
          id: saved.id,
          claimId,
          version: 1,
          reviewStatus: 'PENDING_REVIEW',
        },
        data: {
          reviewStatus: 'REVIEWED',
          reviewedById: staffId,
          reviewedAt: expect.any(Date),
          version: { increment: 1 },
        },
      });
      expect(findCurrentClaim).toHaveBeenCalledWith({
        where: {
          AND: [
            { purchaseRecord: { storeId: { in: [storeId] } } },
            { id: claimId },
          ],
        },
        select: { version: true },
      });
      expect(generate).not.toHaveBeenCalled();
    });

    it('allows Admin without store assignments', async () => {
      findStaff.mockResolvedValue({
        ...profile,
        role: StaffRole.ADMIN,
        assignments: [],
      });
      await review()
        .set('Authorization', 'Bearer fictional-token')
        .send(input)
        .expect(200);
      expect(findCurrentClaim).toHaveBeenCalledWith({
        where: { AND: [{}, { id: claimId }] },
        select: { version: true },
      });
    });

    it.each([StaffRole.STORE_STAFF, StaffRole.WAREHOUSE_STAFF])(
      'denies %s before opening a transaction',
      async (role) => {
        findStaff.mockResolvedValue({ ...profile, role });
        await review()
          .set('Authorization', 'Bearer fictional-token')
          .send(input)
          .expect(403);
        expect(transaction).not.toHaveBeenCalled();
      },
    );

    it('denies inactive staff', async () => {
      findStaff.mockResolvedValue({ ...profile, isActive: false });
      await review()
        .set('Authorization', 'Bearer fictional-token')
        .send(input)
        .expect(403);
      expect(transaction).not.toHaveBeenCalled();
    });

    it('returns 404 when the scoped claim is absent', async () => {
      findCurrentClaim.mockResolvedValue(null);
      await review()
        .set('Authorization', 'Bearer fictional-token')
        .send(input)
        .expect(404);
      expect(findDraft).not.toHaveBeenCalled();
      expect(updateDraft).not.toHaveBeenCalled();
    });

    it('returns 404 when the draft is outside the requested claim', async () => {
      findDraft.mockResolvedValue(null);
      await review()
        .set('Authorization', 'Bearer fictional-token')
        .send(input)
        .expect(404);
      expect(updateDraft).not.toHaveBeenCalled();
    });

    it('returns 409 for an outdated draft', async () => {
      findCurrentClaim.mockResolvedValue({ version: 2 });
      await review()
        .set('Authorization', 'Bearer fictional-token')
        .send(input)
        .expect(409);
      expect(updateDraft).not.toHaveBeenCalled();
    });

    it('returns 409 when the draft changed or was already reviewed', async () => {
      updateDraft.mockResolvedValue({ count: 0 });
      const response = await review()
        .set('Authorization', 'Bearer fictional-token')
        .send(input)
        .expect(409);
      expect(response.body.message).toBe(
        'Reply draft changed or was already reviewed. Refresh drafts.',
      );
      expect(findUpdatedDraft).not.toHaveBeenCalled();
    });
  });

  describe('Saved draft list', () => {
    const list = (id = claimId) =>
      request(app!.getHttpServer()).get(`/api/claims/${id}/reply-drafts`);

    it('requires authentication before opening a read transaction', async () => {
      await list().expect(401);
      expect(transaction).not.toHaveBeenCalled();
      expect(findDrafts).not.toHaveBeenCalled();
    });

    it('rejects malformed claim UUIDs', async () => {
      await list('invalid')
        .set('Authorization', 'Bearer fictional-token')
        .expect(400);
      expect(transaction).not.toHaveBeenCalled();
    });

    it('returns 200 with saved content, attribution, and current freshness without generating', async () => {
      const response = await list()
        .set('Authorization', 'Bearer fictional-token')
        .expect(200);
      expect(response.body).toEqual([
        { ...JSON.parse(JSON.stringify(saved)), isOutdated: false },
      ]);
      expect(findCurrentClaim).toHaveBeenCalledWith({
        where: {
          AND: [
            { purchaseRecord: { storeId: { in: [storeId] } } },
            { id: claimId },
          ],
        },
        select: { version: true },
      });
      expect(findDrafts).toHaveBeenCalledWith({
        where: { claimId },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: 20,
      });
      expect(generate).not.toHaveBeenCalled();
      expect(save).not.toHaveBeenCalled();
    });

    it('marks a draft outdated when the current claim version differs', async () => {
      findCurrentClaim.mockResolvedValue({ version: 2 });
      const response = await list()
        .set('Authorization', 'Bearer fictional-token')
        .expect(200);
      expect(response.body).toEqual([
        { ...JSON.parse(JSON.stringify(saved)), isOutdated: true },
      ]);
    });

    it('returns an empty array for a permitted claim without drafts', async () => {
      findDrafts.mockResolvedValue([]);
      const response = await list()
        .set('Authorization', 'Bearer fictional-token')
        .expect(200);
      expect(response.body).toEqual([]);
    });

    it('allows Admin without assigned stores', async () => {
      findStaff.mockResolvedValue({
        ...profile,
        role: StaffRole.ADMIN,
        assignments: [],
      });
      await list().set('Authorization', 'Bearer fictional-token').expect(200);
      expect(findCurrentClaim).toHaveBeenCalledWith({
        where: { AND: [{}, { id: claimId }] },
        select: { version: true },
      });
    });

    it.each([StaffRole.STORE_STAFF, StaffRole.WAREHOUSE_STAFF])(
      'denies %s before querying drafts',
      async (role) => {
        findStaff.mockResolvedValue({ ...profile, role });
        await list().set('Authorization', 'Bearer fictional-token').expect(403);
        expect(transaction).not.toHaveBeenCalled();
        expect(findDrafts).not.toHaveBeenCalled();
      },
    );

    it('denies inactive staff', async () => {
      findStaff.mockResolvedValue({ ...profile, isActive: false });
      await list().set('Authorization', 'Bearer fictional-token').expect(403);
      expect(transaction).not.toHaveBeenCalled();
    });

    it('returns 404 without reading drafts when the scoped claim is absent', async () => {
      findCurrentClaim.mockResolvedValue(null);
      await list().set('Authorization', 'Bearer fictional-token').expect(404);
      expect(findDrafts).not.toHaveBeenCalled();
    });
  });
});

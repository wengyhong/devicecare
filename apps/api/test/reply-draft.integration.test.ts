import { randomUUID } from 'node:crypto';
import type { StaffAccess } from '../src/auth/staff-access.service.js';
import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  it,
  jest,
} from '@jest/globals';
import { PrismaService } from '../src/database/prisma.service.js';
import { ReplyDraftContextService } from '../src/ai/reply-draft-context.service.js';
import { ReplyDraftService } from '../src/ai/reply-draft.service.js';
import { MockReplyDraftGenerator } from '../src/ai/mock-reply-draft-generator.js';
import type { ReplyDraftGenerator } from '../src/ai/reply-draft-generator.js';
import type { AiConfiguration } from '../src/ai/ai-configuration.js';
import { REPLY_DRAFT_PROMPT_VERSION } from '../src/ai/reply-draft-prompt.js';
import { REPLY_DRAFT_POLICY } from '../src/ai/reply-draft-policy.js';
import type { UpdateReplyDraftInput } from '../src/ai/update-reply-draft.schema.js';
import type { Prisma } from '../src/generated/prisma/client.js';
import {
  ClaimType,
  ClaimStatus,
  ClaimHistoryAction,
  DecisionOutcome,
  ReplyDraftReviewStatus,
  StaffRole,
} from '../src/generated/prisma/enums.js';
import { loadTestDatabaseUrl } from './helpers/test-database.js';

describe('ReplyDraft database behaviour', () => {
  let prisma: PrismaService;
  let claimId: string;
  let purchaseId: string;
  let storeId: string;
  let deviceId: string;
  let generatedById: string;
  let reviewedById: string;
  const staffIds: string[] = [];
  const reviewedAt = new Date('2026-12-16T02:00:00.000Z');

  function draftData(): Prisma.ReplyDraftUncheckedCreateInput {
    return {
      claimId,
      generatedById,
      subject: 'Fictional claim update',
      body: 'Your claim is awaiting assessment.',
      references: [{ source: 'claim', field: 'status' }],
      claimVersion: 1,
      mode: 'mock',
      promptVersion: 'fictional-test-v1',
      policyVersion: 'v1',
    };
  }

  beforeAll(async () => {
    prisma = new PrismaService(loadTestDatabaseUrl());
    await prisma.$connect();
    const staff = await Promise.all(
      [StaffRole.STORE_STAFF, StaffRole.SUPPORT_STAFF, StaffRole.ADMIN].map(
        (role) =>
          prisma.staffProfile.create({
            data: {
              authUserId: randomUUID(),
              displayName: `Fictional Draft ${role}`,
              role,
            },
          }),
      ),
    );
    staffIds.push(...staff.map((profile) => profile.id));
    generatedById = staff[1].id;
    reviewedById = staff[2].id;
    const claim = await prisma.claim.create({
      data: {
        submittedBy: { connect: { id: staff[0].id } },
        type: ClaimType.WARRANTY,
        description: 'Fictional reply-draft database fixture.',
        purchaseRecord: {
          create: {
            purchasedOn: new Date('2026-12-01T00:00:00.000Z'),
            warrantyMonths: 12,
            store: {
              create: {
                code: `T-${randomUUID().slice(0, 8)}`,
                name: 'Fictional Draft Store',
              },
            },
            device: {
              create: {
                serialNumber: `DEMO-${randomUUID()}`,
                brand: 'Fictional',
                modelName: 'Draft Test',
              },
            },
          },
        },
      },
      include: { purchaseRecord: true },
    });
    claimId = claim.id;
    purchaseId = claim.purchaseRecordId;
    storeId = claim.purchaseRecord.storeId;
    deviceId = claim.purchaseRecord.deviceId;
  });

  afterEach(async () => {
    if (claimId) {
      await prisma.replyDraftDeletion.deleteMany({ where: { claimId } });
      await prisma.replyDraft.deleteMany({ where: { claimId } });
      await prisma.claimHistory.deleteMany({ where: { claimId } });
      await prisma.assessment.deleteMany({ where: { claimId } });
      await prisma.decision.deleteMany({ where: { claimId } });
      await prisma.claim.update({
        where: { id: claimId },
        data: { version: 1 },
      });
    }
  });

  afterAll(async () => {
    try {
      if (claimId) await prisma.claim.delete({ where: { id: claimId } });
      if (purchaseId)
        await prisma.purchaseRecord.delete({ where: { id: purchaseId } });
      if (deviceId) await prisma.device.delete({ where: { id: deviceId } });
      if (storeId) await prisma.store.delete({ where: { id: storeId } });
      await prisma?.staffProfile.deleteMany({
        where: { id: { in: staffIds } },
      });
    } finally {
      await prisma?.$disconnect();
    }
  });

  describe('Generated draft persistence', () => {
    it('keeps previews out of the database and saves concurrent retries only once without regenerating', async () => {
      const mock = new MockReplyDraftGenerator();
      const generate = jest
        .fn<ReplyDraftGenerator['generate']>()
        .mockImplementation((context) => mock.generate(context));
      const instance = service({ generate });
      const preview = await instance.preview(claimId, support());
      expect(await prisma.replyDraft.count({ where: { claimId } })).toBe(0);
      const results = await Promise.all(
        Array.from({ length: 4 }, () =>
          instance.save(
            claimId,
            { previewToken: preview.previewToken },
            support(),
          ),
        ),
      );
      expect(new Set(results.map((result) => result.id)).size).toBe(1);
      expect(results[0].id).toBe(preview.id);
      expect(results[0].reviewStatus).toBe('PENDING_REVIEW');
      expect(await prisma.replyDraft.count({ where: { claimId } })).toBe(1);
      expect(generate).toHaveBeenCalledTimes(1);
    });

    it('rejects a preview for another staff member or claim and rechecks store access', async () => {
      const instance = service();
      const preview = await instance.preview(claimId, support());
      const input = { previewToken: preview.previewToken };
      await expect(
        instance.save(randomUUID(), input, support()),
      ).rejects.toMatchObject({ status: 404 });
      await expect(
        instance.save(claimId, input, { ...support(), staffId: reviewedById }),
      ).rejects.toMatchObject({ status: 404 });
      await expect(
        instance.save(claimId, input, { ...support(), storeIds: [] }),
      ).rejects.toMatchObject({ status: 404 });
      expect(await prisma.replyDraft.count({ where: { claimId } })).toBe(0);
    });

    it('rejects modified preview content and previews from an earlier API process', async () => {
      const instance = service();
      const preview = await instance.preview(claimId, support());
      const [payload, signature] = preview.previewToken.split('.');
      const modified = {
        ...JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')),
        body: 'Modified content',
      };
      const token = `${Buffer.from(JSON.stringify(modified)).toString('base64url')}.${signature}`;
      await expect(
        instance.save(claimId, { previewToken: token }, support()),
      ).rejects.toMatchObject({ status: 400 });
      await expect(
        service().save(
          claimId,
          { previewToken: preview.previewToken },
          support(),
        ),
      ).rejects.toMatchObject({ status: 400 });
      expect(await prisma.replyDraft.count({ where: { claimId } })).toBe(0);
    });

    it('rejects an unsaved preview after a claim update but confirms an already saved retry', async () => {
      const instance = service();
      const first = await instance.preview(claimId, support());
      const second = await instance.preview(claimId, support());
      await instance.save(
        claimId,
        { previewToken: first.previewToken },
        support(),
      );
      await prisma.claim.update({
        where: { id: claimId },
        data: { version: { increment: 1 } },
      });
      await expect(
        instance.save(
          claimId,
          { previewToken: second.previewToken },
          support(),
        ),
      ).rejects.toMatchObject({ status: 409 });
      await expect(
        instance.save(claimId, { previewToken: first.previewToken }, support()),
      ).resolves.toMatchObject({ id: first.id });
      expect(await prisma.replyDraft.count({ where: { claimId } })).toBe(1);
    });

    async function generateAndSave(
      instance: ReplyDraftService,
      staff: StaffAccess = support(),
    ) {
      const preview = await instance.preview(claimId, staff);
      return instance.save(
        claimId,
        { previewToken: preview.previewToken },
        staff,
      );
    }

    function support() {
      return {
        staffId: generatedById,
        role: StaffRole.SUPPORT_STAFF,
        storeIds: [storeId],
      };
    }

    function service(
      generator: ReplyDraftGenerator = new MockReplyDraftGenerator(),
      configuration: AiConfiguration = { mode: 'mock' },
    ) {
      return new ReplyDraftService(
        new ReplyDraftContextService(prisma),
        generator,
        configuration,
        prisma,
      );
    }

    it.each<AiConfiguration>([
      { mode: 'mock' },
      { mode: 'gemini', apiKey: 'fictional-key', model: 'fictional-model' },
    ])(
      'returns a persisted pending draft with server-owned $mode metadata',
      async (configuration) => {
        // The generator is a test substitute in both modes; no provider request is made.
        const before = await prisma.claim.findUniqueOrThrow({
          where: { id: claimId },
        });
        const result = await generateAndSave(
          service(new MockReplyDraftGenerator(), configuration),
        );
        expect(result).toMatchObject({
          claimId,
          claimVersion: 1,
          generatedById,
          version: 1,
          subject: 'Update on your DeviceCare claim',
          references: [{ source: 'claim', field: 'status' }],
          reviewStatus: ReplyDraftReviewStatus.PENDING_REVIEW,
          reviewedById: null,
          reviewedAt: null,
          mode: configuration.mode,
          providerModel:
            configuration.mode === 'gemini' ? configuration.model : null,
          promptVersion: REPLY_DRAFT_PROMPT_VERSION,
          policyVersion: REPLY_DRAFT_POLICY.version,
        });
        expect(
          await prisma.replyDraft.findUnique({ where: { id: result.id } }),
        ).toEqual(result);
        expect(
          await prisma.claim.findUnique({ where: { id: claimId } }),
        ).toEqual(before);
        expect(await prisma.claimHistory.count({ where: { claimId } })).toBe(0);
      },
    );

    it('rejects a claim changed during generation without saving a stale draft', async () => {
      const mock = new MockReplyDraftGenerator();
      const generate = jest
        .fn<ReplyDraftGenerator['generate']>()
        .mockImplementation(async (context) => {
          await prisma.claim.update({
            where: { id: claimId },
            data: { version: { increment: 1 } },
          });
          return mock.generate(context);
        });
      await expect(
        generateAndSave(service({ generate })),
      ).rejects.toMatchObject({
        status: 409,
        message:
          'Claim changed before saving the reply. Please generate again.',
      });
      expect(await prisma.replyDraft.count({ where: { claimId } })).toBe(0);
      expect(
        (await prisma.claim.findUniqueOrThrow({ where: { id: claimId } }))
          .version,
      ).toBe(2);
    });

    it.each([StaffRole.STORE_STAFF, StaffRole.WAREHOUSE_STAFF])(
      'denies %s without generating or saving',
      async (role) => {
        const generate = jest.fn<ReplyDraftGenerator['generate']>();
        await expect(
          generateAndSave(service({ generate }), { ...support(), role }),
        ).rejects.toMatchObject({ status: 403 });
        expect(generate).not.toHaveBeenCalled();
        expect(await prisma.replyDraft.count({ where: { claimId } })).toBe(0);
      },
    );

    it('denies cross-store access without generating or saving', async () => {
      const generate = jest.fn<ReplyDraftGenerator['generate']>();
      await expect(
        generateAndSave(service({ generate }), {
          ...support(),
          storeIds: [randomUUID()],
        }),
      ).rejects.toMatchObject({ status: 404 });
      expect(generate).not.toHaveBeenCalled();
      expect(await prisma.replyDraft.count({ where: { claimId } })).toBe(0);
    });

    it('rejects an unavailable generated reference before persistence', async () => {
      const generate = jest
        .fn<ReplyDraftGenerator['generate']>()
        .mockResolvedValue({
          subject: 'Fictional update',
          body: 'Fictional reply.',
          references: [{ source: 'claim', field: 'decision.outcome' }],
        });
      await expect(
        generateAndSave(service({ generate })),
      ).rejects.toMatchObject({ status: 502 });
      expect(await prisma.replyDraft.count({ where: { claimId } })).toBe(0);
    });

    it('rechecks the claim scope inside the save transaction', async () => {
      const contextService = new ReplyDraftContextService(prisma);
      const snapshot = await contextService.findContext(claimId, support());
      const findContext = jest
        .spyOn(contextService, 'findContext')
        .mockResolvedValue(snapshot);
      try {
        const instance = new ReplyDraftService(
          contextService,
          new MockReplyDraftGenerator(),
          { mode: 'mock' },
          prisma,
        );
        await expect(
          generateAndSave(instance, { ...support(), storeIds: [] }),
        ).rejects.toMatchObject({ status: 404 });
        expect(await prisma.replyDraft.count({ where: { claimId } })).toBe(0);
      } finally {
        findContext.mockRestore();
      }
    });

    it('rolls back a failed insert without modifying the claim or leaving a draft', async () => {
      const before = await prisma.claim.findUniqueOrThrow({
        where: { id: claimId },
      });
      await expect(
        generateAndSave(service(), { ...support(), staffId: randomUUID() }),
      ).rejects.toMatchObject({ code: 'P2003' });
      expect(await prisma.replyDraft.count({ where: { claimId } })).toBe(0);
      expect(await prisma.claim.findUnique({ where: { id: claimId } })).toEqual(
        before,
      );
    });
  });

  describe('Reply-draft deletion', () => {
    const support = () => ({
      staffId: generatedById,
      role: StaffRole.SUPPORT_STAFF,
      storeIds: [storeId],
    });
    const service = () =>
      new ReplyDraftService(
        new ReplyDraftContextService(prisma),
        new MockReplyDraftGenerator(),
        { mode: 'mock' },
        prisma,
      );

    it.each([
      ReplyDraftReviewStatus.PENDING_REVIEW,
      ReplyDraftReviewStatus.REVIEWED,
    ])(
      'permanently removes %s content and records an idempotent deletion receipt',
      async (reviewStatus) => {
        const draft = await prisma.replyDraft.create({
          data: {
            ...draftData(),
            reviewStatus,
            ...(reviewStatus === 'REVIEWED'
              ? { reviewedById, reviewedAt }
              : {}),
          },
        });
        const claimBefore = await prisma.claim.findUniqueOrThrow({
          where: { id: claimId },
        });
        const instance = service();
        await instance.delete(
          claimId,
          draft.id,
          { expectedVersion: 1 },
          support(),
        );
        await expect(
          prisma.replyDraft.findUnique({ where: { id: draft.id } }),
        ).resolves.toBeNull();
        await expect(
          prisma.replyDraftDeletion.findUnique({ where: { id: draft.id } }),
        ).resolves.toMatchObject({
          claimId,
          deletedById: generatedById,
          draftVersion: 1,
        });
        await expect(
          instance.delete(claimId, draft.id, { expectedVersion: 1 }, support()),
        ).resolves.toBeUndefined();
        expect(
          await prisma.replyDraftDeletion.count({ where: { claimId } }),
        ).toBe(1);
        expect(
          await prisma.claim.findUnique({ where: { id: claimId } }),
        ).toEqual(claimBefore);
        expect(await prisma.claimHistory.count({ where: { claimId } })).toBe(0);
      },
    );

    it('allows cleanup of outdated drafts by Admin', async () => {
      const draft = await prisma.replyDraft.create({ data: draftData() });
      await prisma.claim.update({
        where: { id: claimId },
        data: { version: 2 },
      });
      await service().delete(
        claimId,
        draft.id,
        { expectedVersion: 1 },
        { staffId: reviewedById, role: StaffRole.ADMIN, storeIds: [] },
      );
      await expect(
        prisma.replyDraftDeletion.findUnique({ where: { id: draft.id } }),
      ).resolves.toMatchObject({ deletedById: reviewedById });
    });

    it('preserves a concurrently changed version', async () => {
      const draft = await prisma.replyDraft.create({
        data: { ...draftData(), version: 2 },
      });
      await expect(
        service().delete(claimId, draft.id, { expectedVersion: 1 }, support()),
      ).rejects.toMatchObject({ status: 409 });
      expect(await prisma.replyDraft.count({ where: { claimId } })).toBe(1);
      expect(
        await prisma.replyDraftDeletion.count({ where: { claimId } }),
      ).toBe(0);
    });

    it('denies other stores and non-draft roles', async () => {
      const draft = await prisma.replyDraft.create({ data: draftData() });
      await expect(
        service().delete(
          claimId,
          draft.id,
          { expectedVersion: 1 },
          { ...support(), storeIds: [] },
        ),
      ).rejects.toMatchObject({ status: 404 });
      await expect(
        service().delete(
          claimId,
          draft.id,
          { expectedVersion: 1 },
          { ...support(), role: StaffRole.STORE_STAFF },
        ),
      ).rejects.toMatchObject({ status: 403 });
      expect(await prisma.replyDraft.count({ where: { claimId } })).toBe(1);
    });

    it('rolls back deletion if its receipt cannot be saved', async () => {
      const draft = await prisma.replyDraft.create({ data: draftData() });
      await expect(
        service().delete(
          claimId,
          draft.id,
          { expectedVersion: 1 },
          { ...support(), staffId: randomUUID() },
        ),
      ).rejects.toMatchObject({ code: 'P2003' });
      await expect(
        prisma.replyDraft.findUnique({ where: { id: draft.id } }),
      ).resolves.toEqual(draft);
      expect(
        await prisma.replyDraftDeletion.count({ where: { claimId } }),
      ).toBe(0);
    });

    it('serializes deletion and Save retries without resurrecting the removed content', async () => {
      const instance = service();
      const preview = await instance.preview(claimId, support());
      const input = { previewToken: preview.previewToken };
      await instance.save(claimId, input, support());
      const results = await Promise.allSettled([
        instance.delete(claimId, preview.id, { expectedVersion: 1 }, support()),
        instance.save(claimId, input, support()),
      ]);
      expect(results[0].status).toBe('fulfilled');
      if (results[1].status === 'rejected')
        expect(results[1].reason).toMatchObject({ status: 409 });
      await expect(
        instance.save(claimId, input, support()),
      ).rejects.toMatchObject({ status: 409 });
      expect(await prisma.replyDraft.count({ where: { claimId } })).toBe(0);
      expect(
        await prisma.replyDraftDeletion.count({ where: { claimId } }),
      ).toBe(1);
    });
  });

  describe('Reply-draft editing', () => {
    function support() {
      return {
        staffId: generatedById,
        role: StaffRole.SUPPORT_STAFF,
        storeIds: [storeId],
      };
    }

    function input(): UpdateReplyDraftInput {
      return {
        subject: 'Edited fictional update',
        body: 'Your claim remains awaiting assessment.',
        references: [{ source: 'claim', field: 'status' }],
        expectedVersion: 1,
      };
    }

    function service(contextService = new ReplyDraftContextService(prisma)) {
      return new ReplyDraftService(
        contextService,
        { generate: jest.fn<ReplyDraftGenerator['generate']>() },
        { mode: 'mock' },
        prisma,
      );
    }

    it.each([
      ReplyDraftReviewStatus.PENDING_REVIEW,
      ReplyDraftReviewStatus.REVIEWED,
    ])(
      'saves edited %s content, increments version, clears approval, and preserves generation metadata',
      async (reviewStatus) => {
        const original = await prisma.replyDraft.create({
          data: {
            ...draftData(),
            reviewStatus,
            ...(reviewStatus === ReplyDraftReviewStatus.REVIEWED
              ? { reviewedById, reviewedAt }
              : {}),
          },
        });
        const claimBefore = await prisma.claim.findUniqueOrThrow({
          where: { id: claimId },
        });
        const result = await service().update(
          claimId,
          original.id,
          input(),
          support(),
        );
        expect(result).toEqual({
          ...original,
          subject: input().subject,
          body: input().body,
          references: input().references,
          version: 2,
          reviewStatus: ReplyDraftReviewStatus.PENDING_REVIEW,
          reviewedById: null,
          reviewedAt: null,
          updatedAt: expect.any(Date),
        });
        expect(
          await prisma.replyDraft.findUnique({ where: { id: original.id } }),
        ).toEqual(result);
        expect(
          await prisma.claim.findUnique({ where: { id: claimId } }),
        ).toEqual(claimBefore);
        expect(await prisma.claimHistory.count({ where: { claimId } })).toBe(0);
      },
    );

    it('allows Admin without assigned stores to edit', async () => {
      const draft = await prisma.replyDraft.create({ data: draftData() });
      await expect(
        service().update(claimId, draft.id, input(), {
          staffId: reviewedById,
          role: StaffRole.ADMIN,
          storeIds: [],
        }),
      ).resolves.toMatchObject({ id: draft.id, version: 2 });
    });

    it('rejects an old draft version without overwriting the successful edit', async () => {
      const draft = await prisma.replyDraft.create({ data: draftData() });
      const saved = await service().update(
        claimId,
        draft.id,
        input(),
        support(),
      );
      await expect(
        service().update(
          claimId,
          draft.id,
          { ...input(), body: 'A conflicting edit.' },
          support(),
        ),
      ).rejects.toMatchObject({
        status: 409,
        message: 'Reply draft changed. Refresh drafts before editing again.',
      });
      expect(
        await prisma.replyDraft.findUnique({ where: { id: draft.id } }),
      ).toEqual(saved);
    });

    it('allows only one of two simultaneous edits of the same version', async () => {
      const draft = await prisma.replyDraft.create({ data: draftData() });
      const results = await Promise.allSettled([
        service().update(
          claimId,
          draft.id,
          { ...input(), body: 'Fictional editor A.' },
          support(),
        ),
        service().update(
          claimId,
          draft.id,
          { ...input(), body: 'Fictional editor B.' },
          support(),
        ),
      ]);
      const successful = results.filter(
        (result) => result.status === 'fulfilled',
      );
      const failed = results.filter((result) => result.status === 'rejected');
      expect(successful).toHaveLength(1);
      expect(failed).toHaveLength(1);
      expect(failed[0].reason).toMatchObject({ status: 409 });
      expect(
        await prisma.replyDraft.findUnique({ where: { id: draft.id } }),
      ).toEqual(successful[0].value);
    });

    it('rejects an outdated draft without altering its content or approval', async () => {
      const original = await prisma.replyDraft.create({
        data: {
          ...draftData(),
          reviewStatus: ReplyDraftReviewStatus.REVIEWED,
          reviewedById,
          reviewedAt,
        },
      });
      await prisma.claim.update({
        where: { id: claimId },
        data: { version: 2 },
      });
      await expect(
        service().update(claimId, original.id, input(), support()),
      ).rejects.toMatchObject({
        status: 409,
        message:
          'Reply draft is outdated. Generate a new draft before editing.',
      });
      expect(
        await prisma.replyDraft.findUnique({ where: { id: original.id } }),
      ).toEqual(original);
    });

    it('rejects a claim version change between context lookup and saving', async () => {
      const original = await prisma.replyDraft.create({ data: draftData() });
      const contextService = new ReplyDraftContextService(prisma);
      const findContext = contextService.findContext.bind(contextService);
      const lookup = jest
        .spyOn(contextService, 'findContext')
        .mockImplementation(async (...args) => {
          const context = await findContext(...args);
          await prisma.claim.update({
            where: { id: claimId },
            data: { version: { increment: 1 } },
          });
          return context;
        });
      try {
        await expect(
          service(contextService).update(
            claimId,
            original.id,
            input(),
            support(),
          ),
        ).rejects.toMatchObject({
          status: 409,
          message: 'Claim changed. Refresh drafts before editing again.',
        });
        expect(
          await prisma.replyDraft.findUnique({ where: { id: original.id } }),
        ).toEqual(original);
      } finally {
        lookup.mockRestore();
      }
    });

    it.each([StaffRole.STORE_STAFF, StaffRole.WAREHOUSE_STAFF])(
      'denies %s without changing the draft',
      async (role) => {
        const original = await prisma.replyDraft.create({ data: draftData() });
        await expect(
          service().update(claimId, original.id, input(), {
            ...support(),
            role,
          }),
        ).rejects.toMatchObject({ status: 403 });
        expect(
          await prisma.replyDraft.findUnique({ where: { id: original.id } }),
        ).toEqual(original);
      },
    );

    it('denies cross-store editing without disclosing the draft', async () => {
      const original = await prisma.replyDraft.create({ data: draftData() });
      await expect(
        service().update(claimId, original.id, input(), {
          ...support(),
          storeIds: [randomUUID()],
        }),
      ).rejects.toMatchObject({ status: 404, message: 'Claim not found' });
      expect(
        await prisma.replyDraft.findUnique({ where: { id: original.id } }),
      ).toEqual(original);
    });

    it('returns 404 for a missing draft', async () => {
      await expect(
        service().update(claimId, randomUUID(), input(), support()),
      ).rejects.toMatchObject({
        status: 404,
        message: 'Reply draft not found',
      });
    });

    it('does not edit a draft through a different claim ID', async () => {
      const original = await prisma.replyDraft.create({ data: draftData() });
      const anotherClaim = await prisma.claim.create({
        data: {
          purchaseRecordId: purchaseId,
          submittedById: staffIds[0],
          type: ClaimType.WARRANTY,
          description: 'Fictional alternative draft claim.',
        },
      });
      try {
        await expect(
          service().update(anotherClaim.id, original.id, input(), support()),
        ).rejects.toMatchObject({
          status: 404,
          message: 'Reply draft not found',
        });
        expect(
          await prisma.replyDraft.findUnique({ where: { id: original.id } }),
        ).toEqual(original);
      } finally {
        await prisma.claim.delete({ where: { id: anotherClaim.id } });
      }
    });

    it.each([
      { source: 'claim' as const, field: 'assessment.findings' as const },
      { source: 'claim' as const, field: 'decision.rejectionReason' as const },
      {
        source: 'history' as const,
        historyId: '11111111-1111-4111-8111-111111111111',
      },
    ])(
      'treats an unavailable staff-supplied reference as HTTP 400 (%j)',
      async (reference) => {
        const original = await prisma.replyDraft.create({ data: draftData() });
        await expect(
          service().update(
            claimId,
            original.id,
            { ...input(), references: [reference] },
            support(),
          ),
        ).rejects.toMatchObject({
          status: 400,
          message: 'Reply references an unavailable source',
        });
        expect(
          await prisma.replyDraft.findUnique({ where: { id: original.id } }),
        ).toEqual(original);
      },
    );

    it('rolls back an insert-invalid edit without clearing an existing review', async () => {
      const original = await prisma.replyDraft.create({
        data: {
          ...draftData(),
          reviewStatus: ReplyDraftReviewStatus.REVIEWED,
          reviewedById,
          reviewedAt,
        },
      });
      // HTTP schema validation will reject this too; direct service invocation exercises database rollback.
      await expect(
        service().update(
          claimId,
          original.id,
          { ...input(), subject: 'S'.repeat(201) },
          support(),
        ),
      ).rejects.toMatchObject({ code: 'P2000' });
      expect(
        await prisma.replyDraft.findUnique({ where: { id: original.id } }),
      ).toEqual(original);
    });
  });

  describe('Human reply-draft review', () => {
    function support() {
      return {
        staffId: generatedById,
        role: StaffRole.SUPPORT_STAFF,
        storeIds: [storeId],
      };
    }

    function service() {
      return new ReplyDraftService(
        new ReplyDraftContextService(prisma),
        { generate: jest.fn<ReplyDraftGenerator['generate']>() },
        { mode: 'mock' },
        prisma,
      );
    }

    it.each([StaffRole.SUPPORT_STAFF, StaffRole.ADMIN])(
      'records review by %s while preserving content and generation metadata',
      async (role) => {
        const original = await prisma.replyDraft.create({ data: draftData() });
        const claimBefore = await prisma.claim.findUniqueOrThrow({
          where: { id: claimId },
        });
        const reviewer =
          role === StaffRole.ADMIN
            ? { staffId: reviewedById, role, storeIds: [] }
            : support();
        const startedAt = Date.now();
        const result = await service().review(
          claimId,
          original.id,
          { expectedVersion: 1 },
          reviewer,
        );
        expect(result).toEqual({
          ...original,
          version: 2,
          reviewStatus: ReplyDraftReviewStatus.REVIEWED,
          reviewedById: reviewer.staffId,
          reviewedAt: expect.any(Date),
          updatedAt: expect.any(Date),
        });
        expect(result.reviewedAt!.getTime()).toBeGreaterThanOrEqual(startedAt);
        expect(result.reviewedAt!.getTime()).toBeLessThanOrEqual(Date.now());
        expect(
          await prisma.replyDraft.findUnique({ where: { id: original.id } }),
        ).toEqual(result);
        expect(
          await prisma.claim.findUnique({ where: { id: claimId } }),
        ).toEqual(claimBefore);
        expect(await prisma.claimHistory.count({ where: { claimId } })).toBe(0);
      },
    );

    it('rejects review of content edited after the person loaded it', async () => {
      const draft = await prisma.replyDraft.create({ data: draftData() });
      const edited = await service().update(
        claimId,
        draft.id,
        {
          subject: 'Edited fictional reply',
          body: 'A newer saved reply.',
          references: [{ source: 'claim', field: 'status' }],
          expectedVersion: 1,
        },
        support(),
      );
      await expect(
        service().review(claimId, draft.id, { expectedVersion: 1 }, support()),
      ).rejects.toMatchObject({
        status: 409,
        message: 'Reply draft changed or was already reviewed. Refresh drafts.',
      });
      expect(
        await prisma.replyDraft.findUnique({ where: { id: draft.id } }),
      ).toEqual(edited);
    });

    it('rejects an already reviewed draft even with its latest version', async () => {
      const draft = await prisma.replyDraft.create({ data: draftData() });
      const reviewed = await service().review(
        claimId,
        draft.id,
        { expectedVersion: 1 },
        support(),
      );
      await expect(
        service().review(
          claimId,
          draft.id,
          { expectedVersion: reviewed.version },
          { staffId: reviewedById, role: StaffRole.ADMIN, storeIds: [] },
        ),
      ).rejects.toMatchObject({ status: 409 });
      expect(
        await prisma.replyDraft.findUnique({ where: { id: draft.id } }),
      ).toEqual(reviewed);
    });

    it('allows only one simultaneous review of the same saved version', async () => {
      const draft = await prisma.replyDraft.create({ data: draftData() });
      const results = await Promise.allSettled([
        service().review(claimId, draft.id, { expectedVersion: 1 }, support()),
        service().review(
          claimId,
          draft.id,
          { expectedVersion: 1 },
          { staffId: reviewedById, role: StaffRole.ADMIN, storeIds: [] },
        ),
      ]);
      const successful = results.filter(
        (result) => result.status === 'fulfilled',
      );
      const failed = results.filter((result) => result.status === 'rejected');
      expect(successful).toHaveLength(1);
      expect(failed).toHaveLength(1);
      expect(failed[0].reason).toMatchObject({ status: 409 });
      expect(
        await prisma.replyDraft.findUnique({ where: { id: draft.id } }),
      ).toEqual(successful[0].value);
    });

    it('does not approve or overwrite content when an edit and review race on the same version', async () => {
      const draft = await prisma.replyDraft.create({ data: draftData() });
      const results = await Promise.allSettled([
        service().review(claimId, draft.id, { expectedVersion: 1 }, support()),
        service().update(
          claimId,
          draft.id,
          {
            subject: 'Competing edited reply',
            body: 'Fictional changed content.',
            references: [{ source: 'claim', field: 'status' }],
            expectedVersion: 1,
          },
          support(),
        ),
      ]);
      const successful = results.filter(
        (result) => result.status === 'fulfilled',
      );
      const failed = results.filter((result) => result.status === 'rejected');
      expect(successful).toHaveLength(1);
      expect(failed).toHaveLength(1);
      expect(failed[0].reason).toMatchObject({ status: 409 });
      expect(
        await prisma.replyDraft.findUnique({ where: { id: draft.id } }),
      ).toEqual(successful[0].value);
    });

    it('refuses an outdated draft without adding review attribution', async () => {
      const draft = await prisma.replyDraft.create({ data: draftData() });
      await prisma.claim.update({
        where: { id: claimId },
        data: { version: 2 },
      });
      await expect(
        service().review(claimId, draft.id, { expectedVersion: 1 }, support()),
      ).rejects.toMatchObject({
        status: 409,
        message:
          'Reply draft is outdated. Generate a new draft before reviewing.',
      });
      expect(
        await prisma.replyDraft.findUnique({ where: { id: draft.id } }),
      ).toEqual(draft);
    });

    it.each([StaffRole.STORE_STAFF, StaffRole.WAREHOUSE_STAFF])(
      'denies %s before opening the review transaction',
      async (role) => {
        const transaction = jest.spyOn(prisma, '$transaction');
        try {
          await expect(
            service().review(
              claimId,
              randomUUID(),
              { expectedVersion: 1 },
              { ...support(), role },
            ),
          ).rejects.toMatchObject({ status: 403 });
          expect(transaction).not.toHaveBeenCalled();
        } finally {
          transaction.mockRestore();
        }
      },
    );

    it.each(['other store', 'no stores', 'missing claim'] as const)(
      'returns 404 for %s and preserves the draft',
      async (scenario) => {
        const draft = await prisma.replyDraft.create({ data: draftData() });
        await expect(
          service().review(
            scenario === 'missing claim' ? randomUUID() : claimId,
            draft.id,
            { expectedVersion: 1 },
            {
              ...support(),
              storeIds:
                scenario === 'no stores'
                  ? []
                  : [scenario === 'other store' ? randomUUID() : storeId],
            },
          ),
        ).rejects.toMatchObject({ status: 404, message: 'Claim not found' });
        expect(
          await prisma.replyDraft.findUnique({ where: { id: draft.id } }),
        ).toEqual(draft);
      },
    );

    it('returns 404 for a missing draft', async () => {
      await expect(
        service().review(
          claimId,
          randomUUID(),
          { expectedVersion: 1 },
          support(),
        ),
      ).rejects.toMatchObject({
        status: 404,
        message: 'Reply draft not found',
      });
    });

    it('does not review a draft through a different claim ID', async () => {
      const draft = await prisma.replyDraft.create({ data: draftData() });
      const anotherClaim = await prisma.claim.create({
        data: {
          purchaseRecordId: purchaseId,
          submittedById: staffIds[0],
          type: ClaimType.WARRANTY,
          description: 'Fictional alternate review claim.',
        },
      });
      try {
        await expect(
          service().review(
            anotherClaim.id,
            draft.id,
            { expectedVersion: 1 },
            support(),
          ),
        ).rejects.toMatchObject({
          status: 404,
          message: 'Reply draft not found',
        });
        expect(
          await prisma.replyDraft.findUnique({ where: { id: draft.id } }),
        ).toEqual(draft);
      } finally {
        await prisma.claim.delete({ where: { id: anotherClaim.id } });
      }
    });

    it('rolls back review when the staff reference cannot be persisted', async () => {
      const draft = await prisma.replyDraft.create({ data: draftData() });
      await expect(
        service().review(
          claimId,
          draft.id,
          { expectedVersion: 1 },
          { ...support(), staffId: randomUUID() },
        ),
      ).rejects.toMatchObject({ code: 'P2003' });
      expect(
        await prisma.replyDraft.findUnique({ where: { id: draft.id } }),
      ).toEqual(draft);
    });
  });

  describe('Saved reply-draft list', () => {
    function support() {
      return {
        staffId: generatedById,
        role: StaffRole.SUPPORT_STAFF,
        storeIds: [storeId],
      };
    }

    function service() {
      return new ReplyDraftService(
        new ReplyDraftContextService(prisma),
        new MockReplyDraftGenerator(),
        { mode: 'mock' },
        prisma,
      );
    }

    it('returns an empty list for an accessible claim with no drafts', async () => {
      await expect(service().list(claimId, support())).resolves.toEqual([]);
    });

    it('returns the newest 20 drafts with stable ID ordering for tied timestamps', async () => {
      const createdAt = new Date('2026-12-16T00:00:00.000Z');
      const rows = await prisma.replyDraft.createManyAndReturn({
        data: Array.from({ length: 22 }, (_, index) => ({
          ...draftData(),
          id: randomUUID(),
          createdAt:
            index === 21 ? new Date('2026-12-17T00:00:00.000Z') : createdAt,
        })),
      });
      const expected = rows
        .sort(
          (a, b) =>
            b.createdAt.getTime() - a.createdAt.getTime() ||
            b.id.localeCompare(a.id),
        )
        .slice(0, 20);
      const result = await service().list(claimId, support());
      expect(result).toEqual(
        expected.map((draft) => ({ ...draft, isOutdated: false })),
      );
    });

    it('flags outdated pending and reviewed drafts without changing stored review attribution', async () => {
      const pending = await prisma.replyDraft.create({ data: draftData() });
      const reviewed = await prisma.replyDraft.create({
        data: {
          ...draftData(),
          reviewStatus: ReplyDraftReviewStatus.REVIEWED,
          reviewedById,
          reviewedAt,
        },
      });
      await prisma.claim.update({
        where: { id: claimId },
        data: { version: 2 },
      });
      const current = await prisma.replyDraft.create({
        data: { ...draftData(), claimVersion: 2 },
      });
      const result = await service().list(claimId, support());
      expect(result).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ id: pending.id, isOutdated: true }),
          expect.objectContaining({
            id: reviewed.id,
            isOutdated: true,
            reviewStatus: ReplyDraftReviewStatus.REVIEWED,
            reviewedById,
            reviewedAt,
          }),
          expect.objectContaining({ id: current.id, isOutdated: false }),
        ]),
      );
      expect(
        await prisma.replyDraft.findUnique({ where: { id: reviewed.id } }),
      ).toEqual(reviewed);
    });

    it('allows Admin without assigned stores to read drafts', async () => {
      const draft = await prisma.replyDraft.create({ data: draftData() });
      await expect(
        service().list(claimId, {
          staffId: reviewedById,
          role: StaffRole.ADMIN,
          storeIds: [],
        }),
      ).resolves.toEqual([{ ...draft, isOutdated: false }]);
    });

    it.each(['other store', 'no stores', 'missing claim'] as const)(
      'returns 404 for %s instead of disclosing drafts',
      async (scenario) => {
        await prisma.replyDraft.create({ data: draftData() });
        await expect(
          service().list(
            scenario === 'missing claim' ? randomUUID() : claimId,
            {
              ...support(),
              storeIds:
                scenario === 'no stores'
                  ? []
                  : [scenario === 'other store' ? randomUUID() : storeId],
            },
          ),
        ).rejects.toMatchObject({ status: 404, message: 'Claim not found' });
      },
    );

    it.each([StaffRole.STORE_STAFF, StaffRole.WAREHOUSE_STAFF])(
      'denies %s before opening a transaction',
      async (role) => {
        const transaction = jest.spyOn(prisma, '$transaction');
        try {
          await expect(
            service().list(claimId, { ...support(), role }),
          ).rejects.toMatchObject({ status: 403 });
          expect(transaction).not.toHaveBeenCalled();
        } finally {
          transaction.mockRestore();
        }
      },
    );
  });

  describe('Authorised reply-draft context', () => {
    it('returns only selected facts and the latest 20 referenceable history entries', async () => {
      await prisma.claim.update({
        where: { id: claimId },
        data: { version: 22 },
      });
      await prisma.assessment.create({
        data: {
          claimId,
          assessorId: reviewedById,
          findings: 'Fictional charging port is loose.',
        },
      });
      await prisma.decision.create({
        data: {
          claimId,
          decidedById: reviewedById,
          outcome: DecisionOutcome.REPAIR,
        },
      });
      const history = await prisma.claimHistory.createManyAndReturn({
        data: Array.from({ length: 22 }, (_, index) => ({
          claimId,
          actorId: staffIds[0],
          claimVersion: index + 1,
          action: ClaimHistoryAction.ASSESSOR_ASSIGNED,
          fromStatus: ClaimStatus.SUBMITTED,
          toStatus: ClaimStatus.SUBMITTED,
          changes: { privateFixture: 'Exclude raw changes from AI input.' },
        })),
      });
      const context = await new ReplyDraftContextService(prisma).findContext(
        claimId,
        {
          staffId: generatedById,
          role: StaffRole.SUPPORT_STAFF,
          storeIds: [storeId],
        },
      );
      expect(context).toEqual({
        id: claimId,
        version: 22,
        type: ClaimType.WARRANTY,
        status: ClaimStatus.SUBMITTED,
        assessment: { findings: 'Fictional charging port is loose.' },
        decision: { outcome: DecisionOutcome.REPAIR, rejectionReason: null },
        history: history
          .sort((a, b) => b.claimVersion - a.claimVersion)
          .slice(0, 20)
          .map(
            ({
              id,
              claimVersion,
              action,
              fromStatus,
              toStatus,
              createdAt,
            }) => ({
              id,
              claimVersion,
              action,
              fromStatus,
              toStatus,
              createdAt,
              completionDetails: null,
            }),
          ),
      });
    });

    it('includes saved completion notes without exposing other history changes', async () => {
      await prisma.claim.update({
        where: { id: claimId },
        data: {
          status: ClaimStatus.RESOLVED,
          resolvedAt: new Date(),
          version: 2,
        },
      });
      try {
        const event = await prisma.claimHistory.create({
          data: {
            claimId,
            actorId: reviewedById,
            claimVersion: 2,
            action: ClaimHistoryAction.ACTION_COMPLETED,
            fromStatus: ClaimStatus.ACTION_IN_PROGRESS,
            toStatus: ClaimStatus.RESOLVED,
            changes: {
              completionDetails:
                ' Charging port replaced and power-on verified. ',
              privateFixture: 'Exclude unrelated data from AI input.',
            },
          },
        });

        const context = await new ReplyDraftContextService(prisma).findContext(
          claimId,
          {
            staffId: generatedById,
            role: StaffRole.SUPPORT_STAFF,
            storeIds: [storeId],
          },
        );

        expect(context.history).toEqual([
          {
            id: event.id,
            claimVersion: 2,
            action: ClaimHistoryAction.ACTION_COMPLETED,
            fromStatus: ClaimStatus.ACTION_IN_PROGRESS,
            toStatus: ClaimStatus.RESOLVED,
            createdAt: event.createdAt,
            completionDetails: 'Charging port replaced and power-on verified.',
          },
        ]);
        expect(JSON.stringify(context)).not.toContain('privateFixture');
      } finally {
        await prisma.claim.update({
          where: { id: claimId },
          data: { status: ClaimStatus.SUBMITTED, resolvedAt: null, version: 1 },
        });
      }
    });

    it('allows Admin without assignments and returns null for absent assessment and decision', async () => {
      await expect(
        new ReplyDraftContextService(prisma).findContext(claimId, {
          staffId: reviewedById,
          role: StaffRole.ADMIN,
          storeIds: [],
        }),
      ).resolves.toEqual({
        id: claimId,
        version: 1,
        type: ClaimType.WARRANTY,
        status: ClaimStatus.SUBMITTED,
        assessment: null,
        decision: null,
        history: [],
      });
    });

    it.each(['another store', 'no stores', 'missing claim'] as const)(
      'returns the same 404 for %s',
      async (scenario) => {
        await expect(
          new ReplyDraftContextService(prisma).findContext(
            scenario === 'missing claim' ? randomUUID() : claimId,
            {
              staffId: generatedById,
              role: StaffRole.SUPPORT_STAFF,
              storeIds:
                scenario === 'no stores'
                  ? []
                  : [scenario === 'another store' ? randomUUID() : storeId],
            },
          ),
        ).rejects.toMatchObject({ status: 404, message: 'Claim not found' });
      },
    );

    it.each([StaffRole.STORE_STAFF, StaffRole.WAREHOUSE_STAFF])(
      'denies %s before querying claim data',
      async (role) => {
        const findFirst = jest.spyOn(prisma.claim, 'findFirst');
        try {
          await expect(
            new ReplyDraftContextService(prisma).findContext(claimId, {
              staffId: generatedById,
              role,
              storeIds: [storeId],
            }),
          ).rejects.toMatchObject({ status: 403 });
          expect(findFirst).not.toHaveBeenCalled();
        } finally {
          findFirst.mockRestore();
        }
      },
    );
  });

  it('persists pending defaults, JSON references, timestamps, and generation attribution', async () => {
    const draft = await prisma.replyDraft.create({ data: draftData() });
    expect(draft).toMatchObject({
      ...draftData(),
      version: 1,
      reviewStatus: ReplyDraftReviewStatus.PENDING_REVIEW,
      reviewedById: null,
      reviewedAt: null,
      providerModel: null,
    });
    expect(draft.createdAt).toBeInstanceOf(Date);
    expect(draft.updatedAt).toBeInstanceOf(Date);
    expect(
      await prisma.claim.findUnique({
        where: { id: claimId },
        include: { replyDrafts: true },
      }),
    ).toMatchObject({ replyDrafts: [{ id: draft.id }] });
    expect(
      await prisma.staffProfile.findUnique({
        where: { id: generatedById },
        include: { generatedReplyDrafts: true },
      }),
    ).toMatchObject({ generatedReplyDrafts: [{ id: draft.id }] });
  });

  it('allows multiple drafts per claim and stores Gemini model metadata', async () => {
    await prisma.replyDraft.create({ data: draftData() });
    const gemini = await prisma.replyDraft.create({
      data: {
        ...draftData(),
        mode: 'gemini',
        providerModel: 'fictional-model',
      },
    });
    expect(gemini).toMatchObject({
      mode: 'gemini',
      providerModel: 'fictional-model',
    });
    expect(await prisma.replyDraft.count({ where: { claimId } })).toBe(2);
  });

  it('stores a complete review and allows its attribution to be cleared together', async () => {
    const draft = await prisma.replyDraft.create({ data: draftData() });
    const reviewed = await prisma.replyDraft.update({
      where: { id: draft.id },
      data: {
        reviewStatus: ReplyDraftReviewStatus.REVIEWED,
        reviewedById,
        reviewedAt,
        version: { increment: 1 },
      },
    });
    expect(reviewed).toMatchObject({
      reviewStatus: ReplyDraftReviewStatus.REVIEWED,
      reviewedById,
      reviewedAt,
      version: 2,
    });
    expect(
      await prisma.staffProfile.findUnique({
        where: { id: reviewedById },
        include: { reviewedReplyDrafts: true },
      }),
    ).toMatchObject({ reviewedReplyDrafts: [{ id: draft.id }] });
    const pending = await prisma.replyDraft.update({
      where: { id: draft.id },
      data: {
        reviewStatus: ReplyDraftReviewStatus.PENDING_REVIEW,
        reviewedById: null,
        reviewedAt: null,
        version: { increment: 1 },
      },
    });
    expect(pending).toMatchObject({
      reviewStatus: ReplyDraftReviewStatus.PENDING_REVIEW,
      reviewedById: null,
      reviewedAt: null,
      version: 3,
    });
  });

  const invalidMetadata = [
    { claimVersion: 0 },
    { claimVersion: -1 },
    { version: 0 },
    { version: -1 },
    { mode: 'unknown' },
    { mode: '' },
    { mode: 'mock', providerModel: 'fictional-model' },
    { mode: 'gemini', providerModel: null },
    { mode: 'gemini', providerModel: '' },
    { mode: 'gemini', providerModel: '   ' },
  ];

  // These are database constraints, not draft-edit/review APIs or permission checks.
  it.each(invalidMetadata)(
    'rejects invalid metadata %j on insert and update',
    async (invalid) => {
      await expect(
        prisma.replyDraft.create({ data: { ...draftData(), ...invalid } }),
      ).rejects.toThrow();
      expect(await prisma.replyDraft.count({ where: { claimId } })).toBe(0);
      const original = await prisma.replyDraft.create({ data: draftData() });
      await expect(
        prisma.replyDraft.update({ where: { id: original.id }, data: invalid }),
      ).rejects.toThrow();
      expect(
        await prisma.replyDraft.findUnique({ where: { id: original.id } }),
      ).toEqual(original);
    },
  );

  it.each([
    ['PENDING_REVIEW', true, false],
    ['PENDING_REVIEW', false, true],
    ['PENDING_REVIEW', true, true],
    ['REVIEWED', false, false],
    ['REVIEWED', true, false],
    ['REVIEWED', false, true],
  ] as const)(
    'rejects inconsistent %s attribution (reviewer %s, time %s)',
    async (reviewStatus, hasReviewer, hasTime) => {
      const invalid = {
        reviewStatus,
        reviewedById: hasReviewer ? reviewedById : null,
        reviewedAt: hasTime ? reviewedAt : null,
      };
      await expect(
        prisma.replyDraft.create({ data: { ...draftData(), ...invalid } }),
      ).rejects.toThrow();
      const original = await prisma.replyDraft.create({ data: draftData() });
      await expect(
        prisma.replyDraft.update({ where: { id: original.id }, data: invalid }),
      ).rejects.toThrow();
      expect(
        await prisma.replyDraft.findUnique({ where: { id: original.id } }),
      ).toEqual(original);
    },
  );

  it.each(['claimId', 'generatedById', 'reviewedById'] as const)(
    'rejects missing %s references on insert and update',
    async (field) => {
      const data = {
        ...draftData(),
        reviewStatus: ReplyDraftReviewStatus.REVIEWED,
        reviewedById,
        reviewedAt,
      };
      const invalid = { [field]: randomUUID() };
      await expect(
        prisma.replyDraft.create({ data: { ...data, ...invalid } }),
      ).rejects.toMatchObject({ code: 'P2003' });
      const original = await prisma.replyDraft.create({ data });
      await expect(
        prisma.replyDraft.update({ where: { id: original.id }, data: invalid }),
      ).rejects.toMatchObject({ code: 'P2003' });
      expect(
        await prisma.replyDraft.findUnique({ where: { id: original.id } }),
      ).toEqual(original);
    },
  );

  it.each(['claim', 'generator', 'reviewer'] as const)(
    'restricts deletion of the referenced %s',
    async (parent) => {
      const draft = await prisma.replyDraft.create({
        data: {
          ...draftData(),
          reviewStatus: ReplyDraftReviewStatus.REVIEWED,
          reviewedById,
          reviewedAt,
        },
      });
      const deletion =
        parent === 'claim'
          ? prisma.claim.delete({ where: { id: claimId } })
          : prisma.staffProfile.delete({
              where: {
                id: parent === 'generator' ? generatedById : reviewedById,
              },
            });
      await expect(deletion).rejects.toMatchObject({ code: 'P2003' });
      expect(
        await prisma.replyDraft.findUnique({ where: { id: draft.id } }),
      ).toEqual(draft);
    },
  );
});
import 'reflect-metadata';

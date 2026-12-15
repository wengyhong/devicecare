import 'reflect-metadata';
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  jest,
} from '@jest/globals';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../src/app.module.js';
import { SupabaseTokenService } from '../src/auth/supabase-token.service.js';
import { PrismaService } from '../src/database/prisma.service.js';
import { MockClaimSummaryGenerator } from '../src/ai/mock-claim-summary-generator.js';
import { CLAIM_SUMMARY_GENERATOR } from '../src/ai/claim-summary-generator.js';
import { ClaimStatus, StaffRole } from '../src/generated/prisma/enums.js';

describe('Claim summary HTTP through AppModule', () => {
  const claimId = '11111111-1111-4111-8111-111111111111';
  const staffId = '22222222-2222-4222-8222-222222222222';
  const storeId = '33333333-3333-4333-8333-333333333333';
  const profile = {
    id: staffId,
    role: StaffRole.STORE_STAFF as StaffRole,
    isActive: true,
    assignments: [{ storeId }],
  };
  const context = {
    status: ClaimStatus.SUBMITTED,
    assessment: null,
    decision: null,
    history: [],
  };
  const findStaff =
    jest.fn<(query: unknown) => Promise<typeof profile | null>>();
  const findClaim =
    jest.fn<(query: unknown) => Promise<typeof context | null>>();
  const verify = jest.fn<SupabaseTokenService['verify']>();
  const generator = new MockClaimSummaryGenerator();
  const generate = jest.spyOn(generator, 'generate');
  let app: INestApplication | undefined;

  beforeEach(async () => {
    findStaff.mockReset().mockResolvedValue(profile);
    findClaim.mockReset().mockResolvedValue(context);
    generate.mockClear();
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
      })
      .overrideProvider(SupabaseTokenService)
      .useValue({ verify })
      .overrideProvider(CLAIM_SUMMARY_GENERATOR)
      .useValue(generator)
      .compile();
    app = module.createNestApplication({ logger: false });
    app.setGlobalPrefix('api');
    await app.init();
  });
  afterEach(async () => {
    await app?.close();
  });
  const summary = (id = claimId) =>
    request(app!.getHttpServer()).post(`/api/claims/${id}/summary`);

  it('requires authentication before reading a claim or generating', async () => {
    await summary().expect(401);
    expect(findClaim).not.toHaveBeenCalled();
    expect(generate).not.toHaveBeenCalled();
  });

  it('rejects malformed UUIDs before the context query', async () => {
    await summary('invalid')
      .set('Authorization', 'Bearer fictional-token')
      .expect(400);
    expect(findClaim).not.toHaveBeenCalled();
    expect(generate).not.toHaveBeenCalled();
  });

  it('returns a labelled mock summary using the verified store scope', async () => {
    const response = await summary()
      .set('Authorization', 'Bearer fictional-token')
      .expect(200);
    expect(response.body).toEqual({
      mode: 'mock',
      summary: {
        overview: 'Mock summary. Current status: Submitted.',
        keyEvents: [],
        outstandingAction: 'Await warehouse assessment.',
      },
    });
    expect(findClaim).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          AND: [
            { purchaseRecord: { storeId: { in: [storeId] } } },
            { id: claimId },
          ],
        },
      }),
    );
    expect(generate).toHaveBeenCalledWith(context);
  });

  it('returns 404 without generating when the scoped query finds no claim', async () => {
    findClaim.mockResolvedValue(null);
    await summary().set('Authorization', 'Bearer fictional-token').expect(404);
    expect(generate).not.toHaveBeenCalled();
  });

  it('denies inactive staff before querying claim data', async () => {
    findStaff.mockResolvedValue({ ...profile, isActive: false });
    await summary().set('Authorization', 'Bearer fictional-token').expect(403);
    expect(findClaim).not.toHaveBeenCalled();
    expect(generate).not.toHaveBeenCalled();
  });
});

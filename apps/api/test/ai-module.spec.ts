import 'reflect-metadata';
import { expect, it } from '@jest/globals';
import { Test } from '@nestjs/testing';
import { AiModule } from '../src/ai/ai.module.js';
import { CLAIM_SUMMARY_GENERATOR } from '../src/ai/claim-summary-generator.js';
import { ClaimSummaryService } from '../src/ai/claim-summary.service.js';
import { MockClaimSummaryGenerator } from '../src/ai/mock-claim-summary-generator.js';
import { DatabaseModule } from '../src/database/database.module.js';
import { PrismaService } from '../src/database/prisma.service.js';
import { AuthModule } from '../src/auth/auth.module.js';
import { AI_CONFIGURATION } from '../src/ai/ai-configuration.js';
import type { AiConfiguration } from '../src/ai/ai-configuration.js';
import { GoogleGenAI } from '@google/genai';
import { GEMINI_CLIENT } from '../src/ai/gemini-client.provider.js';
import { GeminiClaimSummaryGenerator } from '../src/ai/gemini-claim-summary-generator.js';
import { ReplyDraftService } from '../src/ai/reply-draft.service.js';
import { ReplyDraftContextService } from '../src/ai/reply-draft-context.service.js';
import { REPLY_DRAFT_GENERATOR } from '../src/ai/reply-draft-generator.js';
import { GeminiReplyDraftGenerator } from '../src/ai/gemini-reply-draft-generator.js';
import { MockReplyDraftGenerator } from '../src/ai/mock-reply-draft-generator.js';

it.each<AiConfiguration>([
  { mode: 'mock' },
  { mode: 'gemini', apiKey: 'fictional-key', model: 'fictional-model' },
])('registers the provided $mode configuration', async (configuration) => {
  const module = await Test.createTestingModule({
    imports: [
      DatabaseModule.register('postgresql://127.0.0.1:55433/devicecare_test'),
      AuthModule.register('https://exampleproject.supabase.co'),
      AiModule.register(configuration),
    ],
  })
    .overrideProvider(PrismaService)
    .useValue({})
    .compile();

  try {
    expect(module.get(AI_CONFIGURATION)).toEqual(configuration);
    expect(module.get(ReplyDraftService)).toBeInstanceOf(ReplyDraftService);
    expect(module.get(ReplyDraftContextService)).toBeInstanceOf(
      ReplyDraftContextService,
    );
    expect(module.get(REPLY_DRAFT_GENERATOR)).toBeInstanceOf(
      configuration.mode === 'gemini'
        ? GeminiReplyDraftGenerator
        : MockReplyDraftGenerator,
    );
    expect(module.get(CLAIM_SUMMARY_GENERATOR)).toBeInstanceOf(
      configuration.mode === 'gemini'
        ? GeminiClaimSummaryGenerator
        : MockClaimSummaryGenerator,
    );
    const client = module.get<GoogleGenAI | null>(GEMINI_CLIENT);
    if (configuration.mode === 'mock') expect(client).toBeNull();
    else expect(client).toBeInstanceOf(GoogleGenAI);
  } finally {
    await module.close();
  }
});

it('resolves the summary service and its mock generator through AiModule', async () => {
  const module = await Test.createTestingModule({
    imports: [
      DatabaseModule.register('postgresql://127.0.0.1:55433/devicecare_test'),
      AiModule.register(),
      AuthModule.register('https://exampleproject.supabase.co'),
    ],
  })
    .overrideProvider(PrismaService)
    .useValue({})
    .compile();

  try {
    expect(module.get(AI_CONFIGURATION)).toEqual({ mode: 'mock' });
    expect(module.get(ReplyDraftService)).toBeInstanceOf(ReplyDraftService);
    expect(module.get(REPLY_DRAFT_GENERATOR)).toBeInstanceOf(
      MockReplyDraftGenerator,
    );
    expect(module.get(ClaimSummaryService)).toBeInstanceOf(ClaimSummaryService);
    expect(module.get(CLAIM_SUMMARY_GENERATOR)).toBeInstanceOf(
      MockClaimSummaryGenerator,
    );
  } finally {
    await module.close();
  }
});

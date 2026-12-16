import { DynamicModule, Module } from '@nestjs/common';
import { ClaimSummaryContextService } from './claim-summary-context.service.js';
import { ClaimSummaryService } from './claim-summary.service.js';
import { CLAIM_SUMMARY_GENERATOR } from './claim-summary-generator.js';
import { MockClaimSummaryGenerator } from './mock-claim-summary-generator.js';
import { ClaimSummaryController } from './claim-summary.controller.js';
import { AI_CONFIGURATION, AiConfiguration } from './ai-configuration.js';
import { geminiClientProvider } from './gemini-client.provider.js';
import { GeminiClaimSummaryGenerator } from './gemini-claim-summary-generator.js';
import { ReplyDraftContextService } from './reply-draft-context.service.js';
import { ReplyDraftService } from './reply-draft.service.js';
import { REPLY_DRAFT_GENERATOR } from './reply-draft-generator.js';
import { GeminiReplyDraftGenerator } from './gemini-reply-draft-generator.js';
import { MockReplyDraftGenerator } from './mock-reply-draft-generator.js';
import { ReplyDraftController } from './reply-draft.controller.js';

@Module({
  controllers: [ClaimSummaryController, ReplyDraftController],
  providers: [
    ClaimSummaryContextService,
    ClaimSummaryService,
    ReplyDraftContextService,
    ReplyDraftService,
  ],
})
export class AiModule {
  static register(
    configuration: AiConfiguration = { mode: 'mock' },
  ): DynamicModule {
    return {
      module: AiModule,
      providers: [
        {
          provide: AI_CONFIGURATION,
          useValue: configuration,
        },
        geminiClientProvider,
        {
          provide: CLAIM_SUMMARY_GENERATOR,
          useClass:
            configuration.mode === 'gemini'
              ? GeminiClaimSummaryGenerator
              : MockClaimSummaryGenerator,
        },
        {
          provide: REPLY_DRAFT_GENERATOR,
          useClass:
            configuration.mode === 'gemini'
              ? GeminiReplyDraftGenerator
              : MockReplyDraftGenerator,
        },
      ],
    };
  }
}

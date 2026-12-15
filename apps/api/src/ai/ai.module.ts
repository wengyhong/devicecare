import { Module } from '@nestjs/common';
import { ClaimSummaryContextService } from './claim-summary-context.service.js';
import { ClaimSummaryService } from './claim-summary.service.js';
import { CLAIM_SUMMARY_GENERATOR } from './claim-summary-generator.js';
import { MockClaimSummaryGenerator } from './mock-claim-summary-generator.js';
import { ClaimSummaryController } from './claim-summary.controller.js';

@Module({
  controllers: [ClaimSummaryController],
  providers: [
    ClaimSummaryContextService,
    ClaimSummaryService,
    {
      provide: CLAIM_SUMMARY_GENERATOR,
      useClass: MockClaimSummaryGenerator,
    },
  ],
})
export class AiModule {}

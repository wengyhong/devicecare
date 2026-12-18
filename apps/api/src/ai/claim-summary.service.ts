import { Inject, Injectable } from '@nestjs/common';
import type { StaffAccess } from '../auth/staff-access.service.js';
import { ClaimSummaryContextService } from './claim-summary-context.service.js';
import { CLAIM_SUMMARY_GENERATOR } from './claim-summary-generator.js';
import type { ClaimSummaryGenerator } from './claim-summary-generator.js';
import { claimSummarySchema } from './claim-summary.schema.js';

@Injectable()
export class ClaimSummaryService {
  constructor(
    private readonly contextService: ClaimSummaryContextService,
    @Inject(CLAIM_SUMMARY_GENERATOR)
    private readonly generator: ClaimSummaryGenerator,
  ) {}

  async generate(claimId: string, staff: StaffAccess) {
    const context = await this.contextService.findContext(claimId, staff);
    const summary = await this.generator.generate(context);
    return claimSummarySchema.parse(summary);
  }
}

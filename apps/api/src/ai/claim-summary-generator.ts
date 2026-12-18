import type { ClaimSummaryContextService } from './claim-summary-context.service.js';
import type { ClaimSummary } from './claim-summary.schema.js';

export type ClaimSummaryContext = Awaited<
  ReturnType<ClaimSummaryContextService['findContext']>
>;

export interface ClaimSummaryGenerator {
  generate(context: ClaimSummaryContext): Promise<ClaimSummary>;
}

export const CLAIM_SUMMARY_GENERATOR = Symbol('CLAIM_SUMMARY_GENERATOR');

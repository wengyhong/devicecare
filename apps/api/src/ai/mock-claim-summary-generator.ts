import { Injectable } from '@nestjs/common';
import type {
  ClaimSummaryContext,
  ClaimSummaryGenerator,
} from './claim-summary-generator.js';
import { claimSummarySchema } from './claim-summary.schema.js';
import type { ClaimSummary } from './claim-summary.schema.js';

const statusLabels: Record<ClaimSummaryContext['status'], string> = {
  SUBMITTED: 'Submitted',
  ASSESSMENT: 'Assessment',
  DECISION_PENDING: 'Decision pending',
  ACTION_IN_PROGRESS: 'Action in progress',
  RESOLVED: 'Resolved',
};

const outstandingActions: Record<ClaimSummaryContext['status'], string | null> =
  {
    SUBMITTED: 'Await warehouse assessment.',
    ASSESSMENT: 'Complete the assessment.',
    DECISION_PENDING: 'Record an authorised decision.',
    ACTION_IN_PROGRESS: 'Complete the recorded action.',
    RESOLVED: null,
  };

@Injectable()
export class MockClaimSummaryGenerator implements ClaimSummaryGenerator {
  async generate(context: ClaimSummaryContext): Promise<ClaimSummary> {
    return claimSummarySchema.parse({
      overview: `Mock summary. Current status: ${statusLabels[context.status]}.`,
      keyEvents: context.history
        .slice(0, 5)
        .map(
          (event) =>
            `${event.createdAt.toISOString()} — ${event.action}: ${statusLabels[event.toStatus]}.`,
        ),
      outstandingAction: outstandingActions[context.status],
    });
  }
}

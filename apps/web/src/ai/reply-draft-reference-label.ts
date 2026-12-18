import type { ReplyDraft } from './reply-draft';

const claimFieldLabels = {
  type: 'Claim type',
  status: 'Claim status',
  'assessment.findings': 'Assessment findings',
  'decision.outcome': 'Decision outcome',
  'decision.rejectionReason': 'Rejection reason',
};

const policySectionLabels = {
  'return-eligibility': 'Return eligibility',
  'warranty-eligibility': 'Warranty eligibility',
  'independent-checks-and-human-decisions':
    'Independent checks and human decisions',
};

export function replyDraftReferenceLabel(
  reference: ReplyDraft['references'][number],
): string {
  switch (reference.source) {
    case 'claim':
      return claimFieldLabels[reference.field];
    case 'history':
      return `History entry: ${reference.historyId}`;
    case 'policy':
      return `Fictional policy: ${policySectionLabels[reference.sectionId]}`;
  }
}

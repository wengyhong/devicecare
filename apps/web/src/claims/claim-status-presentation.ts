import type { ClaimSummary } from './claim-list';

export const claimStatusPresentation: Record<
  ClaimSummary['status'],
  { label: string; className: string }
> = {
  SUBMITTED: { label: 'Submitted', className: 'claim-status-submitted' },
  ASSESSMENT: { label: 'Assessment', className: 'claim-status-assessment' },
  DECISION_PENDING: {
    label: 'Decision pending',
    className: 'claim-status-decision',
  },
  ACTION_IN_PROGRESS: {
    label: 'Action in progress',
    className: 'claim-status-action',
  },
  RESOLVED: { label: 'Resolved', className: 'claim-status-resolved' },
};

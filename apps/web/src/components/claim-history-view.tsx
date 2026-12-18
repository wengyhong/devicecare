import { ClaimStatusBadge } from './claim-status-badge';
import type { ClaimHistoryEntry } from '@/claims/claim-history';
import {
  CheckCircle2,
  ClipboardList,
  ClipboardCheck,
  Search,
  UserRound,
  Wrench,
} from 'lucide-react';

const actionLabels: Record<ClaimHistoryEntry['action'], string> = {
  CLAIM_SUBMITTED: 'Claim submitted',
  ASSESSOR_ASSIGNED: 'Assessor assigned',
  ASSESSMENT_STARTED: 'Assessment started',
  ASSESSMENT_COMPLETED: 'Assessment completed',
  DECISION_RECORDED: 'Decision recorded',
  ACTION_COMPLETED: 'Action completed',
};

const changeLabels: Record<string, string> = {
  purchaseRecordId: 'Purchase reference',
  type: 'Claim type',
  description: 'Description',
  policyVersion: 'Policy version',
  evaluationDate: 'Eligibility checked on',
  purchaseDate: 'Purchase date',
  purchasedOn: 'Purchase date',
  warrantyMonths: 'Warranty months',
  returnWindowDays: 'Return window (days)',
  previousAssessorId: 'Previous assessor reference',
  assignedAssessorId: 'Assigned assessor reference',
  assessmentId: 'Assessment reference',
  assessorId: 'Assessor reference',
  findings: 'Findings',
  decisionId: 'Decision reference',
  outcome: 'Outcome',
  rejectionReason: 'Rejection reason',
  completionDetails: 'Completion details',
  resolvedAt: 'Resolved at',
};

const actionIcons = {
  CLAIM_SUBMITTED: ClipboardList,
  ASSESSOR_ASSIGNED: UserRound,
  ASSESSMENT_STARTED: Search,
  ASSESSMENT_COMPLETED: ClipboardCheck,
  DECISION_RECORDED: CheckCircle2,
  ACTION_COMPLETED: Wrench,
};

function formatChange(value: ClaimHistoryEntry['changes']): string {
  if (value === null) return 'None';
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  if (typeof value === 'string') return value;
  return JSON.stringify(value, null, 2);
}

export function ClaimHistoryView({
  entries,
}: {
  entries: ClaimHistoryEntry[];
}) {
  return (
    <ol
      className="ml-2 grid gap-3 border-l border-border pl-6"
      aria-label="History events"
    >
      {entries.map((entry) => {
        const Icon = actionIcons[entry.action];
        return (
          <li
            key={entry.id}
            className="relative min-w-0 rounded-xl border border-border bg-surface p-4 sm:p-5"
          >
            <span
              aria-hidden="true"
              className="absolute top-4 -left-10 flex h-7 w-7 items-center justify-center rounded-full border border-border bg-surface-subtle text-primary sm:top-5"
            >
              <Icon size={14} />
            </span>
            <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1">
              <h4 className="min-w-0 break-words font-medium">
                {actionLabels[entry.action]}
              </h4>
              <time
                className="text-xs text-muted-foreground"
                dateTime={entry.createdAt}
              >
                {new Date(entry.createdAt).toLocaleString()}
              </time>
            </div>
            <p className="mt-1 break-words text-xs text-muted-foreground">
              By {entry.actor.displayName}
            </p>
            <p className="mt-3 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
              {entry.fromStatus === null ? (
                'Initial status'
              ) : (
                <ClaimStatusBadge status={entry.fromStatus} />
              )}
              {' → '}
              <ClaimStatusBadge status={entry.toStatus} />
            </p>
            <details className="mt-3 border-t border-border pt-3 text-sm">
              <summary className="w-fit cursor-pointer text-xs text-muted-foreground">
                Recorded changes
              </summary>
              {entry.changes !== null &&
              typeof entry.changes === 'object' &&
              !Array.isArray(entry.changes) ? (
                <dl className="mt-3 grid gap-3 sm:grid-cols-2">
                  {Object.entries(entry.changes).map(([field, value]) => (
                    <div
                      key={field}
                      className="min-w-0 rounded-lg bg-surface-subtle p-3"
                    >
                      <dt className="text-xs text-muted-foreground">
                        {Object.hasOwn(changeLabels, field)
                          ? changeLabels[field]
                          : field}
                      </dt>
                      <dd className="mt-1 whitespace-pre-wrap break-words text-sm">
                        {formatChange(value)}
                      </dd>
                    </div>
                  ))}
                </dl>
              ) : (
                <p className="mt-3 rounded-lg bg-surface-subtle p-3 whitespace-pre-wrap break-words text-sm">
                  {formatChange(entry.changes)}
                </p>
              )}
            </details>
          </li>
        );
      })}
    </ol>
  );
}

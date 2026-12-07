import type { ClaimHistoryEntry } from '@/claims/claim-history';
import type { ClaimSummary } from '@/claims/claim-list';

const actionLabels: Record<ClaimHistoryEntry['action'], string> = {
  CLAIM_SUBMITTED: 'Claim submitted',
  ASSESSOR_ASSIGNED: 'Assessor assigned',
  ASSESSMENT_STARTED: 'Assessment started',
  ASSESSMENT_COMPLETED: 'Assessment completed',
  DECISION_RECORDED: 'Decision recorded',
  ACTION_COMPLETED: 'Action completed',
};
const statusLabels: Record<ClaimSummary['status'], string> = {
  SUBMITTED: 'Submitted',
  ASSESSMENT: 'Assessment',
  DECISION_PENDING: 'Decision pending',
  ACTION_IN_PROGRESS: 'Action in progress',
  RESOLVED: 'Resolved',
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
    <ol className="grid gap-4" aria-label="History events">
      {entries.map((entry) => (
        <li key={entry.id} className="rounded-lg border border-slate-200 p-4">
          <h4>{actionLabels[entry.action]}</h4>
          <p>By {entry.actor.displayName}</p>
          <p>
            <time dateTime={entry.createdAt}>
              {new Date(entry.createdAt).toLocaleString()}
            </time>
          </p>
          <p>
            {entry.fromStatus === null
              ? 'Initial status'
              : statusLabels[entry.fromStatus]}
            {' → '}
            {statusLabels[entry.toStatus]}
          </p>
          <details>
            <summary>Recorded changes</summary>
            {entry.changes !== null &&
            typeof entry.changes === 'object' &&
            !Array.isArray(entry.changes) ? (
              <dl className="mt-3 grid gap-3 sm:grid-cols-2">
                {Object.entries(entry.changes).map(([field, value]) => (
                  <div key={field}>
                    <dt className="text-sm text-slate-600">
                      {Object.hasOwn(changeLabels, field)
                        ? changeLabels[field]
                        : field}
                    </dt>
                    <dd className="whitespace-pre-wrap break-words">
                      {formatChange(value)}
                    </dd>
                  </div>
                ))}
              </dl>
            ) : (
              <p className="whitespace-pre-wrap break-words">
                {formatChange(entry.changes)}
              </p>
            )}
          </details>
        </li>
      ))}
    </ol>
  );
}

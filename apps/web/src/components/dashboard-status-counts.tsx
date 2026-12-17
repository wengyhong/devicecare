import type { DashboardSummary } from '@/dashboard/dashboard-summary';
import { Link } from 'react-router';
import { claimStatusPresentation } from '@/claims/claim-status-presentation';
import { ClaimStatusBadge } from './claim-status-badge';

type Props = {
  counts: DashboardSummary['claimsByStatus'];
};

const statuses: Array<keyof DashboardSummary['claimsByStatus']> = [
  'SUBMITTED',
  'ASSESSMENT',
  'DECISION_PENDING',
  'ACTION_IN_PROGRESS',
  'RESOLVED',
];

export function DashboardStatusCounts({ counts }: Props) {
  return (
    <section aria-label="Claims by status" className="grid gap-3">
      <h3 className="font-semibold text-foreground">Claims by status</h3>
      <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
        {statuses.map((status) => (
          <div
            key={status}
            className="relative rounded-lg border border-border bg-surface p-4 transition-colors hover:border-primary hover:bg-surface-hover focus-within:ring-2 focus-within:ring-focus"
          >
            <dt className="text-sm">
              <Link
                to={`/claims?status=${status}`}
                aria-label={`${claimStatusPresentation[status].label} claims: ${counts[status]}`}
                className="text-primary after:absolute after:inset-0 after:rounded-lg after:content-[''] focus-visible:outline-none"
              >
                <ClaimStatusBadge
                  status={status}
                  className="whitespace-normal"
                />
              </Link>
            </dt>
            <dd className="mt-2 text-2xl font-semibold text-foreground">
              {counts[status]}
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

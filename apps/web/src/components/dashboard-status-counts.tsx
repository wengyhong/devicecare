import type { DashboardSummary } from '@/dashboard/dashboard-summary';

type Props = {
  counts: DashboardSummary['claimsByStatus'];
};

const statuses: Array<{
  status: keyof DashboardSummary['claimsByStatus'];
  label: string;
}> = [
  { status: 'SUBMITTED', label: 'Submitted' },
  { status: 'ASSESSMENT', label: 'Assessment' },
  { status: 'DECISION_PENDING', label: 'Decision pending' },
  { status: 'ACTION_IN_PROGRESS', label: 'Action in progress' },
  { status: 'RESOLVED', label: 'Resolved' },
];

export function DashboardStatusCounts({ counts }: Props) {
  return (
    <section aria-label="Claims by status" className="grid gap-3">
      <h3 className="font-semibold text-slate-900">Claims by status</h3>
      <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
        {statuses.map(({ status, label }) => (
          <div
            key={status}
            className="rounded-lg border border-slate-200 bg-white p-4"
          >
            <dt className="text-sm text-slate-600">{label}</dt>
            <dd className="mt-2 text-2xl font-semibold text-slate-900">
              {counts[status]}
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

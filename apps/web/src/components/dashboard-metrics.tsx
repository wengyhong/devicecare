import type { DashboardSummary } from '@/dashboard/dashboard-summary';

type Props = {
  data: DashboardSummary;
};

export function DashboardMetrics({ data }: Props) {
  const averageResolution =
    data.averageResolutionHours === null
      ? 'No resolved claims'
      : `${data.averageResolutionHours.toFixed(1)} hours`;

  return (
    <dl className="grid grid-cols-1 gap-4 sm:grid-cols-3">
      <div className="rounded-lg border border-slate-200 bg-white p-4">
        <dt className="text-sm text-slate-600">Open claims</dt>
        <dd className="mt-2 text-2xl font-semibold text-slate-900">
          {data.openClaims}
        </dd>
      </div>
      <div className="rounded-lg border border-slate-200 bg-white p-4">
        <dt className="text-sm text-slate-600">Overdue assessments</dt>
        <dd className="mt-2 text-2xl font-semibold text-slate-900">
          {data.overdueAssessments}
        </dd>
      </div>
      <div className="rounded-lg border border-slate-200 bg-white p-4">
        <dt className="text-sm text-slate-600">Average resolution time</dt>
        <dd className="mt-2 text-2xl font-semibold text-slate-900">
          {averageResolution}
        </dd>
      </div>
    </dl>
  );
}

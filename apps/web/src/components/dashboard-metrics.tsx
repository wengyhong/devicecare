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
      <div className="rounded-lg border border-border bg-surface p-4">
        <dt className="text-sm text-muted-foreground">Open claims</dt>
        <dd className="mt-2 text-2xl font-semibold text-foreground">
          {data.openClaims}
        </dd>
      </div>
      <div className="rounded-lg border border-border bg-surface p-4">
        <dt className="text-sm text-muted-foreground">Overdue assessments</dt>
        <dd className="mt-2 text-2xl font-semibold text-foreground">
          {data.overdueAssessments}
        </dd>
      </div>
      <div className="rounded-lg border border-border bg-surface p-4">
        <dt className="text-sm text-muted-foreground">
          Average resolution time
        </dt>
        <dd className="mt-2 text-2xl font-semibold text-foreground">
          {averageResolution}
        </dd>
      </div>
    </dl>
  );
}

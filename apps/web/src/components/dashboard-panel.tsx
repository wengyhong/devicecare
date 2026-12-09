import { useState } from 'react';
import type { ReactNode } from 'react';
import type { StaffAccess } from '@/auth/staff-access';
import { useDashboard } from '@/hooks/use-dashboard';
import { DashboardMetrics } from './dashboard-metrics';
import { DashboardStatusCounts } from './dashboard-status-counts';
import { DashboardStoreCounts } from './dashboard-store-counts';
import { DashboardWorkQueue } from './dashboard-work-queue';
import { Button } from './ui/button';

type Props = {
  accessToken: string;
  staffRole: StaffAccess['role'];
  refreshVersion?: number;
  onSelect: (claimId: string) => void;
};

export function DashboardPanel({
  accessToken,
  staffRole,
  refreshVersion = 0,
  onSelect,
}: Props) {
  const [refreshKey, setRefreshKey] = useState(0);
  const result = useDashboard(accessToken, refreshKey + refreshVersion);
  let content: ReactNode;
  switch (result.status) {
    case 'signed_out':
      return null;
    case 'checking':
      content = <p role="status">Loading dashboard…</p>;
      break;
    case 'unauthenticated':
      content = (
        <p role="alert">
          Your session could not be verified. Please sign out and sign in again.
        </p>
      );
      break;
    case 'forbidden':
      content = (
        <p role="alert">You do not have permission to view the dashboard.</p>
      );
      break;
    case 'error':
      content = <p role="alert">{result.message}</p>;
      break;
    case 'ready':
      content = (
        <div className="grid min-w-0 gap-6">
          <p className="text-sm text-slate-600">
            Updated{' '}
            <time dateTime={result.data.generatedAt}>
              {new Date(result.data.generatedAt).toLocaleString()}
            </time>
            . Times are shown in your local timezone.
          </p>
          <p className="text-sm text-slate-600">
            Fictional assessment SLA: {result.data.assessmentSlaHours} elapsed
            hours from submission, including weekends. Counts cover claims
            permitted to your account across all available history.
          </p>
          <DashboardMetrics data={result.data} />
          <DashboardStatusCounts counts={result.data.claimsByStatus} />
          <DashboardStoreCounts stores={result.data.claimsByStore} />
          <DashboardWorkQueue
            queue={result.data.workQueue}
            staffRole={staffRole}
            onSelect={onSelect}
          />
        </div>
      );
      break;
  }
  return (
    <section
      className="system-card min-w-0"
      aria-label="Operational dashboard"
      aria-busy={result.status === 'checking'}
    >
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h2>Operational dashboard</h2>
        <Button
          type="button"
          variant="outline"
          disabled={result.status === 'checking'}
          onClick={() => setRefreshKey((current) => current + 1)}
        >
          Refresh dashboard
        </Button>
      </div>
      {content}
    </section>
  );
}

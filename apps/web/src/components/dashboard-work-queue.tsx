import type { StaffAccess } from '@/auth/staff-access';
import type {
  DashboardQueueItem,
  DashboardSummary,
} from '@/dashboard/dashboard-summary';
import { Button } from './ui/button';

type Props = {
  queue: DashboardSummary['workQueue'];
  staffRole: StaffAccess['role'];
  onSelect: (claimId: string) => void;
};

const statusLabels: Record<DashboardQueueItem['status'], string> = {
  SUBMITTED: 'Submitted',
  ASSESSMENT: 'Assessment',
  DECISION_PENDING: 'Decision pending',
  ACTION_IN_PROGRESS: 'Action in progress',
  RESOLVED: 'Resolved',
};

function nextAction(
  role: StaffAccess['role'],
  status: DashboardQueueItem['status'],
) {
  if (role === 'ADMIN') {
    if (status === 'SUBMITTED') return 'Assign assessor';
    if (status === 'DECISION_PENDING') return 'Record decision';
  }
  if (role === 'WAREHOUSE_STAFF') {
    if (status === 'SUBMITTED') return 'Start assessment';
    if (status === 'ASSESSMENT') return 'Record findings';
    if (status === 'ACTION_IN_PROGRESS') return 'Record completion';
  }
  return 'View claim';
}

export function DashboardWorkQueue({ queue, staffRole, onSelect }: Props) {
  const cellClassName =
    'border-b border-slate-200 px-3 py-3 text-left align-top';
  return (
    <section aria-label="Your work queue" className="grid min-w-0 gap-3">
      <h3 className="font-semibold text-slate-900">Your work queue</h3>
      <p className="text-sm text-slate-600">
        Showing {queue.items.length} of {queue.total} matching claims, oldest
        submissions first.
      </p>
      {queue.items.length === 0 ? (
        <p>No claims need your attention.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <caption className="pb-3 text-left text-slate-600">
              Open a claim to review it and take an authorised action.
              Submission times use your local timezone.
            </caption>
            <thead>
              <tr>
                <th scope="col" className={cellClassName}>
                  Device serial
                </th>
                <th scope="col" className={cellClassName}>
                  Store
                </th>
                <th scope="col" className={cellClassName}>
                  Status
                </th>
                <th scope="col" className={cellClassName}>
                  Submitted
                </th>
                <th scope="col" className={cellClassName}>
                  Next action
                </th>
              </tr>
            </thead>
            <tbody>
              {queue.items.map((claim) => (
                <tr key={claim.id}>
                  <th scope="row" className={`${cellClassName} break-all`}>
                    {claim.serialNumber}
                  </th>
                  <td className={cellClassName}>
                    {claim.storeCode} — {claim.storeName}
                  </td>
                  <td className={cellClassName}>
                    {statusLabels[claim.status]}
                  </td>
                  <td className={cellClassName}>
                    <time dateTime={claim.createdAt}>
                      {new Date(claim.createdAt).toLocaleString()}
                    </time>
                  </td>
                  <td className={cellClassName}>
                    <Button
                      type="button"
                      variant="outline"
                      aria-label={`${nextAction(staffRole, claim.status)}: ${claim.serialNumber}`}
                      onClick={() => onSelect(claim.id)}
                    >
                      {nextAction(staffRole, claim.status)}
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

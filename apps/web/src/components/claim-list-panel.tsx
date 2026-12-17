import { RefreshButton } from './ui/refresh-button';
import type { Dispatch, ReactNode, SetStateAction } from 'react';
import { useState } from 'react';
import { claimSummarySchema } from '@/claims/claim-list';
import type { GetClaimsQuery } from '@/claims/get-claims';
import { useClaims } from '@/hooks/use-claims';
import { ClaimListTable } from './claim-list-table';
import { Button } from '@/components/ui/button';
import { ClaimDetailsPanel } from './claim-details-panel';
import type { StaffAccess } from '@/auth/staff-access';

type Props = {
  staffRole: StaffAccess['role'];
  accessToken: string;
  refreshVersion?: number;
  canAssignAssessor: boolean;
  warehouseStaffId: string | null;
  onSelect?: (claimId: string) => void;
  query?: GetClaimsQuery;
  onQueryChange?: Dispatch<SetStateAction<GetClaimsQuery>>;
};

export function ClaimListPanel({
  staffRole,
  accessToken,
  refreshVersion = 0,
  canAssignAssessor,
  warehouseStaffId,
  onSelect,
  query: routeQuery,
  onQueryChange,
}: Props) {
  const [selectedClaimId, setSelectedClaimId] = useState<string | null>(null);
  const [localQuery, setLocalQuery] = useState<GetClaimsQuery>({
    page: 1,
    pageSize: 20,
  });
  const query = routeQuery ?? localQuery;
  const setQuery = onQueryChange ?? setLocalQuery;
  const [refreshKey, setRefreshKey] = useState(0);
  const result = useClaims(accessToken, query, refreshKey + refreshVersion);
  let content: ReactNode;

  switch (result.status) {
    case 'signed_out':
      return null;
    case 'checking':
      content = <p role="status">Loading claims…</p>;
      break;
    case 'invalid':
      content = <p role="alert">The claim filters are invalid.</p>;
      break;
    case 'unauthenticated':
      content = (
        <p role="alert">
          Your session could not be verified. Please sign out and sign in again.
        </p>
      );
      break;
    case 'forbidden':
      content = <p role="alert">You do not have permission to view claims.</p>;
      break;
    case 'error':
      content = <p role="alert">{result.message}</p>;
      break;
    case 'ready':
      if (result.data.items.length === 0) {
        content = <p role="status">No claims found.</p>;
      } else {
        content = (
          <ClaimListTable
            items={result.data.items}
            onSelect={onSelect ?? setSelectedClaimId}
          />
        );
      }
      break;
  }

  return (
    <>
      <section className="system-card" aria-label="Claims">
        <div className="flex items-center justify-between gap-3">
          <h2>Claims</h2>
          <RefreshButton
            label="Refresh claims"
            loading={result.status === 'checking'}
            disabled={result.status === 'checking'}
            onClick={() => setRefreshKey((current) => current + 1)}
          />
        </div>
        <div className="grid max-w-xs gap-1">
          <label htmlFor="claim-status-filter">Claim status</label>
          <select
            id="claim-status-filter"
            value={query.status ?? ''}
            className="form-control"
            onChange={(event) => {
              const value = event.target.value;
              if (value === '') {
                setQuery((current) => ({
                  ...current,
                  page: 1,
                  status: undefined,
                }));
                return;
              }
              const parsed = claimSummarySchema.shape.status.safeParse(value);
              if (parsed.success) {
                setQuery((current) => ({
                  ...current,
                  page: 1,
                  status: parsed.data,
                }));
              }
            }}
          >
            <option value="">All statuses</option>
            <option value="SUBMITTED">Submitted</option>
            <option value="ASSESSMENT">Assessment</option>
            <option value="DECISION_PENDING">Decision pending</option>
            <option value="ACTION_IN_PROGRESS">Action in progress</option>
            <option value="RESOLVED">Resolved</option>
          </select>
        </div>
        {content}
        {result.status === 'ready' && (
          <p role="status">
            Page {result.data.page} · {result.data.total} matching claims
          </p>
        )}
        <nav aria-label="Claim list pagination" className="flex gap-3">
          <Button
            type="button"
            variant="outline"
            disabled={result.status !== 'ready' || query.page <= 1}
            onClick={() => {
              setQuery((current) => ({ ...current, page: current.page - 1 }));
            }}
          >
            Previous
          </Button>
          <Button
            type="button"
            variant="outline"
            disabled={
              result.status !== 'ready' ||
              query.page >= 10_000 ||
              query.page * query.pageSize >= result.data.total
            }
            onClick={() => {
              setQuery((current) => ({ ...current, page: current.page + 1 }));
            }}
          >
            Next
          </Button>
        </nav>
      </section>
      {!onSelect && (
        <ClaimDetailsPanel
          staffRole={staffRole}
          accessToken={accessToken}
          canAssignAssessor={canAssignAssessor}
          warehouseStaffId={warehouseStaffId}
          onClaimChanged={() => setRefreshKey((current) => current + 1)}
          claimId={selectedClaimId}
          onClose={() => setSelectedClaimId(null)}
        />
      )}
    </>
  );
}

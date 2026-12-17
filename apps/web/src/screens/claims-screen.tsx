import type { StaffAccess } from '@/auth/staff-access';
import type { GetClaimsQuery } from '@/claims/get-claims';
import { claimSummarySchema } from '@/claims/claim-list';
import { ClaimListPanel } from '@/components/claim-list-panel';
import { Link, useSearchParams } from 'react-router';

type Props = {
  staff: StaffAccess;
  accessToken: string;
  refreshVersion: number;
  onSelect: (claimId: string) => void;
};

export default function ClaimsScreen({ staff, ...props }: Props) {
  const [parameters, setParameters] = useSearchParams();
  const rawPage = parameters.get('page') ?? '1';
  const rawStatus = parameters.get('status');
  const status =
    rawStatus === null
      ? undefined
      : claimSummarySchema.shape.status.safeParse(rawStatus);
  const page = Number(rawPage);
  if (
    !/^\d+$/.test(rawPage) ||
    page < 1 ||
    page > 10_000 ||
    parameters.getAll('page').length > 1 ||
    parameters.getAll('status').length > 1 ||
    status?.success === false
  ) {
    return (
      <section className="system-card">
        <p role="alert">The claim filters are invalid.</p>
        <Link className="text-link" to="/claims">
          Reset filters
        </Link>
      </section>
    );
  }
  const query: GetClaimsQuery = { page, pageSize: 20, status: status?.data };
  return (
    <ClaimListPanel
      {...props}
      staffRole={staff.role}
      canAssignAssessor={staff.role === 'ADMIN'}
      warehouseStaffId={staff.role === 'WAREHOUSE_STAFF' ? staff.staffId : null}
      query={query}
      onQueryChange={(update) => {
        const next = typeof update === 'function' ? update(query) : update;
        const search = new URLSearchParams();
        if (next.status) search.set('status', next.status);
        if (next.page !== 1) search.set('page', String(next.page));
        setParameters(search);
      }}
    />
  );
}

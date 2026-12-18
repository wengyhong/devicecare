import { Link } from 'react-router';
import type { ReactNode } from 'react';
import { useClaims } from '@/hooks/use-claims';
import { ClaimListTable } from './claim-list-table';

type Props = { accessToken: string; onSelect: (claimId: string) => void };

export function RecentClaimsPanel({ accessToken, onSelect }: Props) {
  // The Claims API supplies store scope and newest-first ordering, including resolved claims.
  const result = useClaims(accessToken, { page: 1, pageSize: 5 });
  let content: ReactNode;
  switch (result.status) {
    case 'signed_out':
      return null;
    case 'checking':
      content = <p role="status">Loading recent claims…</p>;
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
    case 'invalid':
    case 'error':
      content = (
        <p role="alert">
          Unable to load recent claims. Open Claims to try again.
        </p>
      );
      break;
    case 'ready':
      content =
        result.data.items.length === 0 ? (
          <p>No claims found for your assigned stores.</p>
        ) : (
          <ClaimListTable
            items={result.data.items}
            onSelect={onSelect}
            showDescription={false}
          />
        );
      break;
  }
  return (
    <section
      aria-label="Recent claims"
      className="grid min-w-0 gap-3"
      aria-busy={result.status === 'checking'}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3>Recent claims</h3>
        <Link className="text-link" to="/claims">
          View all claims
        </Link>
      </div>
      {content}
    </section>
  );
}

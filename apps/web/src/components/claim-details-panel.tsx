import { useState } from 'react';
import type { ReactNode } from 'react';
import { useClaimDetails } from '@/hooks/use-claim-details';
import { Button } from '@/components/ui/button';
import { ClaimDetailsView } from './claim-details-view';
import { ClaimHistoryPanel } from './claim-history-panel';
import { AssessorAssignmentForm } from './assessor-assignment-form';

type Props = {
  accessToken: string;
  claimId: string | null;
  onClose: () => void;
  canAssignAssessor: boolean;
};

export function ClaimDetailsPanel({
  accessToken,
  claimId,
  onClose,
  canAssignAssessor,
}: Props) {
  const [refreshKey, setRefreshKey] = useState(0);
  const result = useClaimDetails(accessToken, claimId, refreshKey);
  let content: ReactNode;

  switch (result.status) {
    case 'signed_out':
    case 'idle':
      return null;
    case 'checking':
      content = <p role="status">Loading claim details…</p>;
      break;
    case 'invalid':
      content = <p role="alert">The claim ID is invalid.</p>;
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
        <p role="alert">You do not have permission to view this claim.</p>
      );
      break;
    case 'not_found':
      content = <p role="alert">No claim was found in your permitted scope.</p>;
      break;
    case 'error':
      content = <p role="alert">{result.message}</p>;
      break;
    case 'ready':
      content = (
        <>
          <ClaimDetailsView claim={result.data} />
          {canAssignAssessor && result.data.status === 'SUBMITTED' && (
            <AssessorAssignmentForm
              key={`${result.data.id}:${result.data.version}`}
              claimId={result.data.id}
              expectedVersion={result.data.version}
              accessToken={accessToken}
              onAssigned={() => setRefreshKey((current) => current + 1)}
            />
          )}
          <ClaimHistoryPanel
            key={result.data.id}
            accessToken={accessToken}
            claimId={result.data.id}
          />
        </>
      );
      break;
  }

  return (
    <section className="system-card" aria-label="Claim details">
      <h2>Claim details</h2>
      <div className="flex flex-wrap gap-3">
        <Button
          type="button"
          variant="outline"
          disabled={result.status === 'checking'}
          onClick={() => setRefreshKey((current) => current + 1)}
        >
          Refresh details
        </Button>
        <Button type="button" variant="outline" onClick={onClose}>
          Close details
        </Button>
      </div>
      {content}
    </section>
  );
}

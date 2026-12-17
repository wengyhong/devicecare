import { RefreshButton } from './ui/refresh-button';
import { useState } from 'react';
import type { ReactNode } from 'react';
import { useClaimHistory } from '@/hooks/use-claim-history';
import { ClaimHistoryView } from './claim-history-view';

export function ClaimHistoryPanel({
  accessToken,
  claimId,
}: {
  accessToken: string;
  claimId: string;
}) {
  const [refreshKey, setRefreshKey] = useState(0);
  const result = useClaimHistory(accessToken, claimId, refreshKey);
  let content: ReactNode;
  switch (result.status) {
    case 'signed_out':
    case 'idle':
      return null;
    case 'checking':
      content = <p role="status">Loading claim history…</p>;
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
        <p role="alert">
          You do not have permission to view this claim history.
        </p>
      );
      break;
    case 'not_found':
      content = <p role="alert">No claim was found in your permitted scope.</p>;
      break;
    case 'error':
      content = <p role="alert">{result.message}</p>;
      break;
    case 'ready':
      content =
        result.data.length === 0 ? (
          <p role="status">No history recorded.</p>
        ) : (
          <ClaimHistoryView entries={result.data} />
        );
      break;
  }
  return (
    <section aria-label="Claim history" className="mt-6 grid gap-3">
      <div className="flex items-center justify-between gap-3">
        <h3>Claim history</h3>
        <RefreshButton
          label="Refresh history"
          loading={result.status === 'checking'}
          disabled={result.status === 'checking'}
          onClick={() => setRefreshKey((current) => current + 1)}
        />
      </div>
      {content}
    </section>
  );
}

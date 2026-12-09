import { StrictMode, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { useClaimAttachments } from '../../../apps/web/src/hooks/use-claim-attachments';

function Snapshot({
  token,
  claimId,
  refreshKey,
}: {
  token: string | null;
  claimId: string | null;
  refreshKey: number;
}) {
  const result = useClaimAttachments(token, claimId, refreshKey);
  return <output aria-label="Photo state">{JSON.stringify(result)}</output>;
}

function Harness() {
  const [token, setToken] = useState<string | null>('fictional-photos-token');
  const [claimId, setClaimId] = useState<string | null>(
    '11111111-1111-4111-8111-111111111111',
  );
  const [refreshKey, setRefreshKey] = useState(0);
  const [visible, setVisible] = useState(true);
  return (
    <>
      <button onClick={() => setToken(null)}>Clear token</button>
      <button onClick={() => setToken('fictional-new-token')}>
        Change token
      </button>
      <button onClick={() => setClaimId(null)}>Clear claim</button>
      <button
        onClick={() => setClaimId('22222222-2222-4222-8222-222222222222')}
      >
        Change claim
      </button>
      <button onClick={() => setRefreshKey((current) => current + 1)}>
        Refresh
      </button>
      <button onClick={() => setVisible(false)}>Unmount</button>
      {visible && (
        <Snapshot token={token} claimId={claimId} refreshKey={refreshKey} />
      )}
    </>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Harness />
  </StrictMode>,
);

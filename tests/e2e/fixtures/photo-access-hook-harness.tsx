import { StrictMode, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { usePhotoAccessUrl } from '../../../apps/web/src/hooks/use-photo-access-url';

function Snapshot({
  token,
  claimId,
  attachmentId,
  refreshKey,
}: {
  token: string | null;
  claimId: string | null;
  attachmentId: string | null;
  refreshKey: number;
}) {
  const result = usePhotoAccessUrl(token, claimId, attachmentId, refreshKey);
  return (
    <output aria-label="Photo access state">{JSON.stringify(result)}</output>
  );
}

function Harness() {
  const [token, setToken] = useState<string | null>('fictional-token');
  const [claimId, setClaimId] = useState<string | null>('fictional-claim');
  const [attachmentId, setAttachmentId] = useState<string | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const [visible, setVisible] = useState(true);
  return (
    <>
      <button onClick={() => setAttachmentId('fictional-photo')}>
        View photo
      </button>
      <button onClick={() => setToken(null)}>Clear token</button>
      <button onClick={() => setClaimId(null)}>Clear claim</button>
      <button onClick={() => setAttachmentId(null)}>Clear photo</button>
      <button onClick={() => setToken('fictional-new-token')}>
        Change token
      </button>
      <button onClick={() => setClaimId('fictional-new-claim')}>
        Change claim
      </button>
      <button onClick={() => setAttachmentId('fictional-new-photo')}>
        Change photo
      </button>
      <button onClick={() => setRefreshKey((current) => current + 1)}>
        Refresh
      </button>
      <button onClick={() => setVisible(false)}>Unmount</button>
      {visible && (
        <Snapshot
          token={token}
          claimId={claimId}
          attachmentId={attachmentId}
          refreshKey={refreshKey}
        />
      )}
    </>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Harness />
  </StrictMode>,
);

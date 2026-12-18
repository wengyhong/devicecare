import { StrictMode, useState } from 'react';
import { createRoot } from 'react-dom/client';
import '../../../apps/web/src/styles.css';
import { ClaimAttachmentsPanel } from '../../../apps/web/src/components/claim-attachments-panel';

function Harness() {
  const [token, setToken] = useState('fictional-token');
  const [claimId, setClaimId] = useState(
    '11111111-1111-4111-8111-111111111111',
  );
  const [submits, setSubmits] = useState(0);
  const [refreshVersion, setRefreshVersion] = useState(0);
  const [parentUpdates, setParentUpdates] = useState(0);
  return (
    <>
      <button onClick={() => setRefreshVersion((value) => value + 1)}>
        Notify uploaded photo
      </button>
      <button onClick={() => setParentUpdates((value) => value + 1)}>
        Re-render parent
      </button>
      <button onClick={() => setToken('')}>Clear token</button>
      <button onClick={() => setToken('second-fictional-token')}>
        Change token
      </button>
      <button onClick={() => setClaimId('')}>Clear claim</button>
      <button
        onClick={() => setClaimId('44444444-4444-4444-8444-444444444444')}
      >
        Change claim
      </button>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          setSubmits((value) => value + 1);
        }}
      >
        <ClaimAttachmentsPanel
          accessToken={token}
          claimId={claimId}
          refreshVersion={refreshVersion}
        />
      </form>
      <output aria-label="Submission count">{submits}</output>
      <output aria-label="Parent update count">{parentUpdates}</output>
    </>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Harness />
  </StrictMode>,
);

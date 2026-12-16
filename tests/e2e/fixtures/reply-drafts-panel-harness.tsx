import { StrictMode, useState } from 'react';
import { createRoot } from 'react-dom/client';
import '../../../apps/web/src/styles.css';
import { ReplyDraftsPanel } from '../../../apps/web/src/components/reply-drafts-panel';

function Harness() {
  const params = new URLSearchParams(window.location.search);
  const [visible, setVisible] = useState(true);
  const [claimId, setClaimId] = useState<string | null>(
    params.has('idle') ? null : '11111111-1111-4111-8111-111111111111',
  );
  const [accessToken, setAccessToken] = useState<string | null>(
    params.has('signedOut') ? null : 'fictional-drafts-token',
  );
  const [submits, setSubmits] = useState(0);
  return (
    <>
      <button onClick={() => setVisible(false)}>Close drafts</button>
      <button
        onClick={() => setClaimId('22222222-2222-4222-8222-222222222222')}
      >
        Change claim
      </button>
      <button onClick={() => setAccessToken('fictional-new-token')}>
        Change session
      </button>
      <button onClick={() => setAccessToken(null)}>Sign out</button>
      <div
        onSubmit={(event) => {
          if (event.defaultPrevented) return;
          event.preventDefault();
          setSubmits((current) => current + 1);
        }}
      >
        {visible && (
          <ReplyDraftsPanel claimId={claimId} accessToken={accessToken} />
        )}
      </div>
      <output aria-label="Form submits">{submits}</output>
    </>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Harness />
  </StrictMode>,
);

import { StrictMode, useState } from 'react';
import { createRoot } from 'react-dom/client';
import '../../../apps/web/src/styles.css';
import { ClaimSummaryPanel } from '../../../apps/web/src/components/claim-summary-panel';

function Harness() {
  const [visible, setVisible] = useState(true);
  const [claimId, setClaimId] = useState(
    '11111111-1111-4111-8111-111111111111',
  );
  const [submits, setSubmits] = useState(0);
  return (
    <>
      <button onClick={() => setVisible(false)}>Close summary</button>
      <button
        onClick={() => setClaimId('22222222-2222-4222-8222-222222222222')}
      >
        Change claim
      </button>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          setSubmits((current) => current + 1);
        }}
      >
        {visible && (
          <ClaimSummaryPanel
            claimId={claimId}
            accessToken="fictional-summary-panel-token"
          />
        )}
      </form>
      <output aria-label="Form submits">{submits}</output>
    </>
  );
}
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Harness />
  </StrictMode>,
);

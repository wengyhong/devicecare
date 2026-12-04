import { StrictMode, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { ClaimDecisionForm } from '../../../apps/web/src/components/claim-decision-form';

function Harness() {
  const [recordedCount, setRecordedCount] = useState(0);
  const [visible, setVisible] = useState(true);
  return (
    <>
      <button onClick={() => setVisible(false)}>Unmount form</button>
      {visible && (
        <ClaimDecisionForm
          claimId="11111111-1111-4111-8111-111111111111"
          expectedVersion={5}
          accessToken="fictional-decision-token"
          onRecorded={() => setRecordedCount((current) => current + 1)}
        />
      )}
      <output aria-label="Recorded decisions">{recordedCount}</output>
    </>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Harness />
  </StrictMode>,
);

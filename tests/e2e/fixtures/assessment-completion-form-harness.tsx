import { StrictMode, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { AssessmentCompletionForm } from '../../../apps/web/src/components/assessment-completion-form';

function Harness() {
  const [confirmedCount, setConfirmedCount] = useState(0);
  const [visible, setVisible] = useState(true);
  return (
    <>
      <button onClick={() => setVisible(false)}>Unmount form</button>
      {visible && (
        <AssessmentCompletionForm
          claimId="11111111-1111-4111-8111-111111111111"
          expectedVersion={4}
          accessToken="fictional-completion-token"
          onCompleted={() => setConfirmedCount((current) => current + 1)}
        />
      )}
      <output aria-label="Confirmed completions">{confirmedCount}</output>
    </>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Harness />
  </StrictMode>,
);

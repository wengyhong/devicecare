import { StrictMode, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { AssessorAssignmentForm } from '../../../apps/web/src/components/assessor-assignment-form';

function Harness() {
  const [confirmedCount, setConfirmedCount] = useState(0);
  return (
    <>
      <AssessorAssignmentForm
        claimId="11111111-1111-4111-8111-111111111111"
        expectedVersion={3}
        accessToken="fictional-assignment-token"
        onAssigned={() => setConfirmedCount((current) => current + 1)}
      />
      <output aria-label="Confirmed assignments">{confirmedCount}</output>
    </>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Harness />
  </StrictMode>,
);

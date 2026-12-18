import { StrictMode, useState } from 'react';
import { createRoot } from 'react-dom/client';
import '../../../apps/web/src/styles.css';
import { RetryOutboxEventButton } from '../../../apps/web/src/components/retry-outbox-event-button';

function Harness() {
  const [visible, setVisible] = useState(true);
  const [generation, setGeneration] = useState(0);
  const [callbacks, setCallbacks] = useState(0);
  const [submits, setSubmits] = useState(0);
  return (
    <>
      <button onClick={() => setVisible(false)}>Unmount retry</button>
      <button
        onClick={() => {
          setGeneration((current) => current + 1);
          setVisible(true);
        }}
      >
        Remount refreshed event
      </button>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          setSubmits((current) => current + 1);
        }}
      >
        {visible && (
          <RetryOutboxEventButton
            key={generation}
            eventId="11111111-1111-4111-8111-111111111111"
            expectedAttemptCount={5}
            accessToken="fictional-retry-button-token"
            onRequeued={() => setCallbacks((current) => current + 1)}
          />
        )}
      </form>
      <output aria-label="Requeue callbacks">{callbacks}</output>
      <output aria-label="Form submits">{submits}</output>
    </>
  );
}
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Harness />
  </StrictMode>,
);

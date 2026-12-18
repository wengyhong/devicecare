import { StrictMode, useState } from 'react';
import { createRoot } from 'react-dom/client';
import '../../../apps/web/src/styles.css';
import { OutboxEventListPanel } from '../../../apps/web/src/components/outbox-event-list-panel';

const parameters = new URLSearchParams(window.location.search);

function Harness() {
  const [token, setToken] = useState(
    parameters.has('signed-out') ? '' : 'fictional-panel-token',
  );
  const [selected, setSelected] = useState<string | null>(null);
  const [submits, setSubmits] = useState(0);
  return (
    <>
      <button onClick={() => setToken('')}>Clear token</button>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          setSubmits((current) => current + 1);
        }}
      >
        <OutboxEventListPanel
          accessToken={token}
          onSelectClaim={parameters.has('plain') ? undefined : setSelected}
        />
      </form>
      <output aria-label="Selected claim">{selected ?? 'None'}</output>
      <output aria-label="Submission count">{submits}</output>
    </>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Harness />
  </StrictMode>,
);

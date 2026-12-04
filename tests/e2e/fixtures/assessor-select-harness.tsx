import { StrictMode, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { AssessorSelect } from '../../../apps/web/src/components/assessor-select';

function Harness() {
  const [value, setValue] = useState('');
  const [token, setToken] = useState('fictional-assessor-token');
  const [disabled, setDisabled] = useState(false);
  const [visible, setVisible] = useState(true);
  const [submits, setSubmits] = useState(0);
  return (
    <>
      <button onClick={() => setDisabled((current) => !current)}>
        Toggle disabled
      </button>
      <button onClick={() => setToken('')}>Clear token</button>
      <button onClick={() => setToken('fictional-new-token')}>
        Change token
      </button>
      <button onClick={() => setVisible(false)}>Unmount selector</button>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          setSubmits((current) => current + 1);
        }}
      >
        {visible && (
          <AssessorSelect
            accessToken={token}
            value={value}
            onChange={setValue}
            disabled={disabled}
          />
        )}
      </form>
      <output aria-label="Selected assessor">{value}</output>
      <output aria-label="Submission count">{submits}</output>
    </>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Harness />
  </StrictMode>,
);

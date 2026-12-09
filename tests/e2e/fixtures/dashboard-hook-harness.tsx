import { StrictMode, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { useDashboard } from '../../../apps/web/src/hooks/use-dashboard';

function Snapshot({
  token,
  refreshKey,
}: {
  token: string | null;
  refreshKey: number;
}) {
  const result = useDashboard(token, refreshKey);
  return <output aria-label="Dashboard state">{JSON.stringify(result)}</output>;
}

function Harness() {
  const [token, setToken] = useState<string | null>(
    'fictional-dashboard-token',
  );
  const [refreshKey, setRefreshKey] = useState(0);
  const [visible, setVisible] = useState(true);
  return (
    <>
      <button onClick={() => setToken(null)}>Clear token</button>
      <button onClick={() => setToken('fictional-new-token')}>
        Change token
      </button>
      <button onClick={() => setRefreshKey((current) => current + 1)}>
        Refresh
      </button>
      <button onClick={() => setVisible(false)}>Unmount</button>
      {visible && <Snapshot token={token} refreshKey={refreshKey} />}
    </>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Harness />
  </StrictMode>,
);

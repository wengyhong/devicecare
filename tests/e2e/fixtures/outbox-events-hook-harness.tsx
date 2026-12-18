import { StrictMode, useState } from 'react';
import { createRoot } from 'react-dom/client';
import type { GetOutboxEventsQuery } from '../../../apps/web/src/automation/get-outbox-events';
import { useOutboxEvents } from '../../../apps/web/src/hooks/use-outbox-events';

function Snapshot({
  token,
  query,
  refreshKey,
}: {
  token: string | null;
  query: GetOutboxEventsQuery;
  refreshKey: number;
}) {
  const result = useOutboxEvents(token, query, refreshKey);
  return (
    <output aria-label="Automation event state">
      {JSON.stringify(result)}
    </output>
  );
}

function Harness() {
  const [token, setToken] = useState<string | null>('fictional-outbox-token');
  const [query, setQuery] = useState<GetOutboxEventsQuery>({
    page: 1,
    pageSize: 20,
    status: 'FAILED',
  });
  const [refreshKey, setRefreshKey] = useState(0);
  const [visible, setVisible] = useState(true);
  return (
    <>
      <button onClick={() => setToken(null)}>Clear token</button>
      <button onClick={() => setToken('fictional-new-token')}>
        Change token
      </button>
      <button
        onClick={() =>
          setQuery((current) => ({ ...current, page: current.page + 1 }))
        }
      >
        Next page
      </button>
      <button
        onClick={() => setQuery((current) => ({ ...current, pageSize: 5 }))}
      >
        Change page size
      </button>
      <button
        onClick={() =>
          setQuery((current) => ({ ...current, status: 'PENDING' }))
        }
      >
        Change status
      </button>
      <button onClick={() => setQuery((current) => ({ ...current }))}>
        Same query
      </button>
      <button onClick={() => setRefreshKey((current) => current + 1)}>
        Refresh
      </button>
      <button onClick={() => setVisible(false)}>Unmount</button>
      {visible && (
        <Snapshot token={token} query={{ ...query }} refreshKey={refreshKey} />
      )}
    </>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Harness />
  </StrictMode>,
);

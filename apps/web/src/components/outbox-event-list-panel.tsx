import { RefreshButton } from './ui/refresh-button';
import { useId, useState } from 'react';
import type { ReactNode } from 'react';
import type { GetOutboxEventsQuery } from '@/automation/get-outbox-events';
import { outboxStatusSchema } from '@/automation/outbox-event-list';
import { useOutboxEvents } from '@/hooks/use-outbox-events';
import { OutboxEventListTable } from './outbox-event-list-table';
import { OutboxEventAttemptsPanel } from './outbox-event-attempts-panel';
import { Button } from './ui/button';

type Props = {
  accessToken: string;
  onSelectClaim?: (claimId: string) => void;
};

export function OutboxEventListPanel({ accessToken, onSelectClaim }: Props) {
  const statusFilterId = useId();
  const [selectedEventId, setSelectedEventId] = useState<string | null>(null);
  const [query, setQuery] = useState<GetOutboxEventsQuery>({
    page: 1,
    pageSize: 20,
    status: 'FAILED',
  });
  const [refreshKey, setRefreshKey] = useState(0);
  const [requeued, setRequeued] = useState(false);
  const result = useOutboxEvents(accessToken, query, refreshKey);
  let content: ReactNode;

  switch (result.status) {
    case 'signed_out':
      return null;
    case 'checking':
      content = <p role="status">Loading automation events…</p>;
      break;
    case 'invalid':
      content = <p role="alert">The automation event filters are invalid.</p>;
      break;
    case 'unauthenticated':
      content = (
        <p role="alert">
          Your session could not be verified. Please sign out and sign in again.
        </p>
      );
      break;
    case 'forbidden':
      content = (
        <p role="alert">Admin access is required to view automation events.</p>
      );
      break;
    case 'error':
      content = <p role="alert">{result.message}</p>;
      break;
    case 'ready':
      content = (
        <>
          <p className="text-sm text-muted-foreground">
            Showing {result.data.items.length} of {result.data.total} events.
          </p>
          {result.data.items.length === 0 ? (
            <p role="status">No automation events found.</p>
          ) : (
            <OutboxEventListTable
              key={refreshKey}
              items={result.data.items}
              accessToken={accessToken}
              onRequeued={() => {
                setRequeued(true);
                setRefreshKey((current) => current + 1);
              }}
              onSelectClaim={onSelectClaim}
              onSelectEvent={setSelectedEventId}
            />
          )}
        </>
      );
      break;
  }

  return (
    <section
      className="system-card min-w-0"
      aria-label="Automation events"
      aria-busy={result.status === 'checking'}
    >
      <div className="flex items-center justify-between gap-3">
        <h2>Automation events</h2>
        <RefreshButton
          label="Refresh events"
          loading={result.status === 'checking'}
          disabled={result.status === 'checking'}
          onClick={() => setRefreshKey((current) => current + 1)}
        />
      </div>
      <p className="text-sm text-muted-foreground">
        Development notification previews only. No customer messages are sent.
      </p>
      <div className="grid max-w-xs gap-1">
        <label htmlFor={statusFilterId}>Event status</label>
        <select
          id={statusFilterId}
          value={query.status ?? 'FAILED'}
          className="form-control"
          onChange={(event) => {
            const parsed = outboxStatusSchema.safeParse(event.target.value);
            if (!parsed.success) return;
            setQuery((current) => ({
              ...current,
              page: 1,
              status: parsed.data,
            }));
          }}
        >
          <option value="FAILED">Failed</option>
          <option value="PENDING">Pending</option>
          <option value="PROCESSING">Processing</option>
          <option value="DELIVERED">Delivered</option>
        </select>
      </div>
      {content}
      {requeued && (
        <p role="status" aria-label="Retry confirmation">
          Event requeued. Delivery will be attempted by the worker.
        </p>
      )}
      {result.status === 'ready' && (
        <p role="status" aria-label="Automation event page">
          Page {result.data.page} · {result.data.total} matching events
        </p>
      )}
      <nav
        aria-label="Automation event pagination"
        className="flex flex-wrap gap-3"
      >
        <Button
          type="button"
          variant="outline"
          disabled={result.status !== 'ready' || query.page <= 1}
          onClick={() =>
            setQuery((current) => ({ ...current, page: current.page - 1 }))
          }
        >
          Previous
        </Button>
        <Button
          type="button"
          variant="outline"
          disabled={
            result.status !== 'ready' ||
            query.page >= 10_000 ||
            query.page * query.pageSize >= result.data.total
          }
          onClick={() =>
            setQuery((current) => ({ ...current, page: current.page + 1 }))
          }
        >
          Next
        </Button>
      </nav>
      {selectedEventId && (
        <OutboxEventAttemptsPanel
          key={selectedEventId}
          eventId={selectedEventId}
          accessToken={accessToken}
          refreshKey={refreshKey}
          onClose={() => setSelectedEventId(null)}
        />
      )}
    </section>
  );
}

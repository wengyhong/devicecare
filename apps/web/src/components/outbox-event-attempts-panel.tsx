import { RefreshButton } from './ui/refresh-button';
import { useState } from 'react';
import type { ReactNode } from 'react';
import type { OutboxDeliveryAttempt } from '@/automation/outbox-event-attempts';
import { useOutboxEventAttempts } from '@/hooks/use-outbox-event-attempts';
import { Button } from './ui/button';

const statusLabels: Record<OutboxDeliveryAttempt['status'], string> = {
  STARTED: 'Started',
  SUCCEEDED: 'Succeeded',
  FAILED: 'Failed',
  LEASE_EXPIRED: 'Lease expired',
};
type Props = {
  accessToken: string;
  eventId: string;
  refreshKey?: number;
  onClose: () => void;
};

export function OutboxEventAttemptsPanel({
  accessToken,
  eventId,
  refreshKey = 0,
  onClose,
}: Props) {
  const [retryKey, setRetryKey] = useState(0);
  const result = useOutboxEventAttempts(
    accessToken,
    eventId,
    `${refreshKey}:${retryKey}`,
  );
  let content: ReactNode;
  switch (result.status) {
    case 'signed_out':
      return null;
    case 'checking':
      content = <p role="status">Loading delivery attempts...</p>;
      break;
    case 'invalid':
      content = <p role="alert">The automation event ID is invalid.</p>;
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
        <p role="alert">Admin access is required to view delivery attempts.</p>
      );
      break;
    case 'not_found':
      content = <p role="alert">Automation event not found.</p>;
      break;
    case 'error':
      content = <p role="alert">{result.message}</p>;
      break;
    case 'ready':
      content = (
        <>
          <p>
            Showing {result.data.items.length} most recent attempts of{' '}
            {result.data.total} total.
          </p>
          {result.data.items.length === 0 ? (
            <p role="status">No delivery attempts yet.</p>
          ) : (
            <div className="min-w-0 overflow-x-auto">
              <table className="w-full min-w-[760px] text-sm">
                <caption className="pb-3 text-left">
                  Delivery attempts, newest first. Times are shown in your local
                  timezone.
                </caption>
                <thead>
                  <tr>
                    {[
                      'Attempt',
                      'Status',
                      'Started',
                      'Finished',
                      'HTTP status',
                      'Error',
                    ].map((heading) => (
                      <th
                        key={heading}
                        scope="col"
                        className="px-3 py-2 text-left"
                      >
                        {heading}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {result.data.items.map((attempt) => (
                    <tr key={attempt.id}>
                      <td className="px-3 py-2">{attempt.attemptNumber}</td>
                      <td className="px-3 py-2">
                        {statusLabels[attempt.status]}
                      </td>
                      <td className="px-3 py-2">
                        <time dateTime={attempt.startedAt}>
                          {new Date(attempt.startedAt).toLocaleString()}
                        </time>
                      </td>
                      <td className="px-3 py-2">
                        {attempt.finishedAt ? (
                          <time dateTime={attempt.finishedAt}>
                            {new Date(attempt.finishedAt).toLocaleString()}
                          </time>
                        ) : (
                          'In progress'
                        )}
                      </td>
                      <td className="px-3 py-2">
                        {attempt.httpStatus ?? 'None'}
                      </td>
                      <td className="max-w-xs break-words px-3 py-2">
                        {attempt.error ?? 'None'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      );
      break;
  }
  return (
    <section
      aria-label="Delivery attempts"
      aria-busy={result.status === 'checking'}
      className="grid min-w-0 gap-3 rounded-lg border border-border p-4"
    >
      <h3>Delivery attempts</h3>
      <p className="break-all">Event: {eventId}</p>
      <div className="flex flex-wrap gap-3">
        <RefreshButton
          label="Refresh attempts"
          loading={result.status === 'checking'}
          disabled={result.status === 'checking'}
          onClick={() => setRetryKey((current) => current + 1)}
        />
        <Button type="button" variant="outline" onClick={onClose}>
          Close attempts
        </Button>
      </div>
      {content}
    </section>
  );
}

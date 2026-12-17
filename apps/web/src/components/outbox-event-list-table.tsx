import type { OutboxEventSummary } from '@/automation/outbox-event-list';
import { Button } from './ui/button';
import { RetryOutboxEventButton } from './retry-outbox-event-button';

type Props = {
  items: OutboxEventSummary[];
  onSelectClaim?: (claimId: string) => void;
  onSelectEvent?: (eventId: string) => void;
  accessToken?: string;
  onRequeued?: () => void;
};

const statusLabels: Record<OutboxEventSummary['status'], string> = {
  PENDING: 'Pending',
  PROCESSING: 'Processing',
  DELIVERED: 'Delivered',
  FAILED: 'Failed',
};

export function OutboxEventListTable({
  items,
  onSelectClaim,
  onSelectEvent,
  accessToken,
  onRequeued,
}: Props) {
  const cellClassName = 'border-b border-border px-3 py-3 text-left align-top';

  return (
    <div className="min-w-0 overflow-x-auto">
      <table className="w-full min-w-[1080px] text-sm">
        <caption className="pb-3 text-left text-muted-foreground">
          Automation events. Times are shown in your local timezone.
        </caption>
        <thead>
          <tr>
            {[
              'Event ID',
              'Claim ID',
              'Event type',
              'Status',
              'Attempts',
              'Latest error',
              'Created',
              'Next attempt',
              'Actions',
            ].map((heading) => (
              <th key={heading} scope="col" className={cellClassName}>
                {heading}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {items.map((event) => (
            <tr key={event.id}>
              <td className={`${cellClassName} break-all`}>
                {onSelectEvent ? (
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => onSelectEvent(event.id)}
                  >
                    {event.id}
                  </Button>
                ) : (
                  event.id
                )}
              </td>
              <td className={`${cellClassName} break-all`}>
                {onSelectClaim ? (
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => onSelectClaim(event.claimId)}
                  >
                    {event.claimId}
                  </Button>
                ) : (
                  event.claimId
                )}
              </td>
              <td className={cellClassName}>{event.eventType}</td>
              <td className={cellClassName}>{statusLabels[event.status]}</td>
              <td className={cellClassName}>{event.attemptCount}</td>
              <td className={`${cellClassName} max-w-xs break-words`}>
                {event.lastError ?? 'None'}
              </td>
              <td className={cellClassName}>
                <time dateTime={event.createdAt}>
                  {new Date(event.createdAt).toLocaleString()}
                </time>
              </td>
              <td className={cellClassName}>
                {event.status === 'PENDING' ? (
                  <time dateTime={event.nextAttemptAt}>
                    {new Date(event.nextAttemptAt).toLocaleString()}
                  </time>
                ) : (
                  '—'
                )}
              </td>
              <td className={cellClassName}>
                {event.status === 'FAILED' && accessToken ? (
                  <RetryOutboxEventButton
                    accessToken={accessToken}
                    eventId={event.id}
                    expectedAttemptCount={event.attemptCount}
                    onRequeued={onRequeued}
                  ></RetryOutboxEventButton>
                ) : (
                  '—'
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

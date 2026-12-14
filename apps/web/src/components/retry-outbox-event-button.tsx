import { useEffect, useRef, useState } from 'react';
import { retryOutboxEvent } from '@/automation/retry-outbox-event';
import { Button } from './ui/button';

type Props = {
  eventId: string;
  expectedAttemptCount: number;
  accessToken: string;
  onRequeued?: () => void;
};

const failureMessages = {
  invalid:
    'The retry request is invalid. Refresh the event before trying again.',
  unauthenticated:
    'Your session could not be verified. Please sign out and sign in again.',
  forbidden: 'Admin access is required to retry automation events.',
  not_found:
    'Automation event not found. Refresh the event before trying again.',
  conflict:
    'The event has changed or is no longer eligible for retry. Refresh the event before trying again.',
};

export function RetryOutboxEventButton({
  eventId,
  expectedAttemptCount,
  accessToken,
  onRequeued,
}: Props) {
  const [pending, setPending] = useState(false);
  const [requeued, setRequeued] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [requiresRefresh, setRequiresRefresh] = useState(false);
  const inFlight = useRef(false);
  const mounted = useRef(false);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  async function handleClick() {
    if (inFlight.current || requeued || requiresRefresh) return;
    inFlight.current = true;
    setPending(true);
    setErrorMessage(null);
    let confirmed = false;
    try {
      const result = await retryOutboxEvent(
        eventId,
        expectedAttemptCount,
        accessToken,
      );
      if (!mounted.current) return;
      if (result.status === 'ready') {
        setRequeued(true);
        confirmed = true;
      } else {
        setErrorMessage(failureMessages[result.status]);
        setRequiresRefresh(true);
      }
    } catch {
      if (mounted.current) {
        setErrorMessage(
          'Unable to confirm the retry. Refresh the event before trying again.',
        );
        setRequiresRefresh(true);
      }
    } finally {
      inFlight.current = false;
      if (mounted.current) setPending(false);
    }
    if (confirmed && mounted.current) onRequeued?.();
  }

  return (
    <div className="grid gap-3" aria-busy={pending}>
      {errorMessage && <p role="alert">{errorMessage}</p>}
      {requeued && (
        <p role="status">
          Event requeued. Delivery will be attempted by the worker.
        </p>
      )}
      <Button
        type="button"
        disabled={pending || requeued || requiresRefresh}
        onClick={() => {
          void handleClick();
        }}
      >
        {pending ? 'Requesting retry...' : 'Retry event'}
      </Button>
    </div>
  );
}

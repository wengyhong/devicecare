import { useEffect, useState } from 'react';
import { getOutboxEventAttempts } from '@/automation/get-outbox-event-attempts';
import type { GetOutboxEventAttemptsResult } from '@/automation/get-outbox-event-attempts';

type Result =
  GetOutboxEventAttemptsResult | { status: 'error'; message: string };

export function useOutboxEventAttempts(
  accessToken: string | null,
  eventId: string,
  refreshKey: string | number = 0,
) {
  const key = JSON.stringify([accessToken, eventId, refreshKey]);
  const [snapshot, setSnapshot] = useState<{
    key: string;
    result: Result;
  } | null>(null);
  useEffect(() => {
    if (!accessToken) return;
    const controller = new AbortController();
    getOutboxEventAttempts(eventId, accessToken, controller.signal)
      .then((result) => {
        if (!controller.signal.aborted) setSnapshot({ key, result });
      })
      .catch(() => {
        if (!controller.signal.aborted)
          setSnapshot({
            key,
            result: {
              status: 'error',
              message: 'Unable to load delivery attempts. Please try again.',
            },
          });
      });
    return () => controller.abort();
  }, [accessToken, eventId, refreshKey, key]);
  if (!accessToken) return { status: 'signed_out' as const };
  if (snapshot?.key !== key) return { status: 'checking' as const };
  return snapshot.result;
}

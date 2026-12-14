import { useEffect, useState } from 'react';
import { getOutboxEvents } from '@/automation/get-outbox-events';
import type {
  GetOutboxEventsQuery,
  GetOutboxEventsResult,
} from '@/automation/get-outbox-events';

type OutboxEventsResult =
  GetOutboxEventsResult | { status: 'error'; message: string };

type OutboxEventsSnapshot = {
  key: string;
  result: OutboxEventsResult;
};

export function useOutboxEvents(
  accessToken: string | null,
  query: GetOutboxEventsQuery,
  refreshKey = 0,
) {
  const { page, pageSize, status } = query;
  const key = JSON.stringify([accessToken, page, pageSize, status, refreshKey]);
  const [snapshot, setSnapshot] = useState<OutboxEventsSnapshot | null>(null);

  useEffect(() => {
    if (!accessToken) return;

    const controller = new AbortController();
    getOutboxEvents({ page, pageSize, status }, accessToken, controller.signal)
      .then((result) => {
        if (controller.signal.aborted) return;
        setSnapshot({ key, result });
      })
      .catch(() => {
        if (controller.signal.aborted) return;
        setSnapshot({
          key,
          result: {
            status: 'error',
            message: 'Unable to load automation events. Please try again.',
          },
        });
      });

    return () => {
      controller.abort();
    };
  }, [accessToken, page, pageSize, status, refreshKey, key]);

  if (!accessToken) return { status: 'signed_out' as const };
  if (snapshot?.key !== key) return { status: 'checking' as const };
  return snapshot.result;
}

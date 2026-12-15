import { useEffect, useState } from 'react';
import { getNotificationPreviews } from '@/automation/get-notification-previews';
import type {
  GetNotificationPreviewsResult,
  NotificationPreviewQuery,
} from '@/automation/get-notification-previews';

type Result = GetNotificationPreviewsResult | { status: 'error' };

export function useNotificationPreviews(
  accessToken: string,
  query: NotificationPreviewQuery,
  refreshKey: number,
) {
  const { page, pageSize } = query;
  const key = JSON.stringify([accessToken, page, pageSize, refreshKey]);
  const [snapshot, setSnapshot] = useState<{
    key: string;
    result: Result;
  } | null>(null);

  useEffect(() => {
    if (!accessToken) return;
    const controller = new AbortController();
    getNotificationPreviews({ page, pageSize }, accessToken, controller.signal)
      .then((result) => {
        if (!controller.signal.aborted) setSnapshot({ key, result });
      })
      .catch(() => {
        if (!controller.signal.aborted)
          setSnapshot({ key, result: { status: 'error' } });
      });
    return () => controller.abort();
  }, [accessToken, page, pageSize, key]);

  if (!accessToken) return { status: 'signed_out' as const };
  if (snapshot?.key !== key) return { status: 'checking' as const };
  return snapshot.result;
}

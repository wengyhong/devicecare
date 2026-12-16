import { useEffect, useState } from 'react';
import { getReplyDrafts } from '@/ai/get-reply-drafts';
import type { GetReplyDraftsResult } from '@/ai/get-reply-drafts';

type DraftsResult = GetReplyDraftsResult | { status: 'error'; message: string };
type DraftsSnapshot = { key: string; result: DraftsResult };

export function useReplyDrafts(
  accessToken: string | null,
  claimId: string | null,
  refreshKey = 0,
) {
  const key = JSON.stringify([accessToken, claimId, refreshKey]);
  const [snapshot, setSnapshot] = useState<DraftsSnapshot | null>(null);

  useEffect(() => {
    if (!accessToken || !claimId) return;

    const controller = new AbortController();
    getReplyDrafts(claimId, accessToken, controller.signal)
      .then((result) => {
        if (!controller.signal.aborted) setSnapshot({ key, result });
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setSnapshot({
            key,
            result: {
              status: 'error',
              message: 'Unable to load reply drafts. Please try again.',
            },
          });
        }
      });

    return () => controller.abort();
  }, [accessToken, claimId, refreshKey, key]);

  if (!accessToken) return { status: 'signed_out' as const };
  if (!claimId) return { status: 'idle' as const };
  if (snapshot?.key !== key) return { status: 'checking' as const };
  return snapshot.result;
}

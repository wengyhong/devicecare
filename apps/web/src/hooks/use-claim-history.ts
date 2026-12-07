import { useEffect, useState } from 'react';
import { getClaimHistory } from '@/claims/get-claim-history';
import type { GetClaimHistoryResult } from '@/claims/get-claim-history';

type HistoryResult =
  GetClaimHistoryResult | { status: 'error'; message: string };
type HistorySnapshot = { key: string; result: HistoryResult };

export function useClaimHistory(
  accessToken: string | null,
  claimId: string | null,
  refreshKey = 0,
) {
  const key = JSON.stringify([accessToken, claimId, refreshKey]);
  const [snapshot, setSnapshot] = useState<HistorySnapshot | null>(null);
  useEffect(() => {
    if (!accessToken || !claimId) return;
    const controller = new AbortController();
    getClaimHistory(claimId, accessToken, controller.signal)
      .then((result) => {
        if (!controller.signal.aborted) setSnapshot({ key, result });
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setSnapshot({
            key,
            result: {
              status: 'error',
              message: 'Unable to load claim history. Please try again.',
            },
          });
        }
      });
    return () => {
      controller.abort();
    };
  }, [accessToken, claimId, refreshKey, key]);
  if (!accessToken) return { status: 'signed_out' as const };
  if (!claimId) return { status: 'idle' as const };
  if (snapshot?.key !== key) return { status: 'checking' as const };
  return snapshot.result;
}

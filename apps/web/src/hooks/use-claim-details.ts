import { useEffect, useState } from 'react';
import { getClaimDetails } from '@/claims/get-claim-details';
import type { GetClaimDetailsResult } from '@/claims/get-claim-details';

type DetailsResult =
  GetClaimDetailsResult | { status: 'error'; message: string };

type DetailsSnapshot = {
  key: string;
  result: DetailsResult;
};

export function useClaimDetails(
  accessToken: string | null,
  claimId: string | null,
  refreshKey = 0,
) {
  const key = JSON.stringify([accessToken, claimId, refreshKey]);
  const [snapshot, setSnapshot] = useState<DetailsSnapshot | null>(null);

  useEffect(() => {
    if (!accessToken || !claimId) return;

    const controller = new AbortController();
    getClaimDetails(claimId, accessToken, controller.signal)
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
            message: 'Unable to load claim details. Please try again.',
          },
        });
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

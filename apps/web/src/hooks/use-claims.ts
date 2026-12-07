import { useEffect, useState } from 'react';
import { getClaims } from '@/claims/get-claims';
import type { GetClaimsQuery, GetClaimsResult } from '@/claims/get-claims';

type ClaimsResult = GetClaimsResult | { status: 'error'; message: string };

type ClaimsSnapshot = {
  key: string;
  result: ClaimsResult;
};

export function useClaims(
  accessToken: string | null,
  query: GetClaimsQuery,
  refreshKey = 0,
) {
  const { page, pageSize, status } = query;
  const key = JSON.stringify([accessToken, page, pageSize, status, refreshKey]);
  const [snapshot, setSnapshot] = useState<ClaimsSnapshot | null>(null);

  useEffect(() => {
    if (!accessToken) return;

    const controller = new AbortController();
    getClaims({ page, pageSize, status }, accessToken, controller.signal)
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
            message: 'Unable to load claims. Please try again.',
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

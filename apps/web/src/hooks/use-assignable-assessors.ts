import { useEffect, useState } from 'react';
import { getAssignableAssessors } from '@/claims/get-assignable-assessors';
import type { GetAssignableAssessorsResult } from '@/claims/get-assignable-assessors';

type AssessorsResult =
  GetAssignableAssessorsResult | { status: 'error'; message: string };
type AssessorsSnapshot = { key: string; result: AssessorsResult };

export function useAssignableAssessors(
  accessToken: string | null,
  refreshKey = 0,
) {
  const key = JSON.stringify([accessToken, refreshKey]);
  const [snapshot, setSnapshot] = useState<AssessorsSnapshot | null>(null);

  useEffect(() => {
    if (!accessToken) return;
    const controller = new AbortController();

    getAssignableAssessors(accessToken, controller.signal)
      .then((result) => {
        if (!controller.signal.aborted) setSnapshot({ key, result });
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setSnapshot({
            key,
            result: {
              status: 'error',
              message: 'Unable to load assessors. Please try again.',
            },
          });
        }
      });

    return () => {
      controller.abort();
    };
  }, [accessToken, refreshKey, key]);

  if (!accessToken) return { status: 'signed_out' as const };
  if (snapshot?.key !== key) return { status: 'checking' as const };
  return snapshot.result;
}

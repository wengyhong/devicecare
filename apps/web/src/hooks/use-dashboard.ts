import { useEffect, useState } from 'react';
import { getDashboard } from '@/dashboard/get-dashboard';
import type { GetDashboardResult } from '@/dashboard/get-dashboard';

type DashboardResult =
  GetDashboardResult | { status: 'error'; message: string };

type DashboardSnapshot = {
  key: string;
  result: DashboardResult;
};

export function useDashboard(accessToken: string | null, refreshKey = 0) {
  const key = JSON.stringify([accessToken, refreshKey]);
  const [snapshot, setSnapshot] = useState<DashboardSnapshot | null>(null);

  useEffect(() => {
    if (!accessToken) return;

    const controller = new AbortController();
    getDashboard(accessToken, controller.signal)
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
            message: 'Unable to load dashboard. Please try again.',
          },
        });
      });

    return () => {
      controller.abort();
    };
  }, [accessToken, refreshKey, key]);

  if (!accessToken) return { status: 'signed_out' as const };
  if (snapshot?.key !== key) return { status: 'checking' as const };
  return snapshot.result;
}

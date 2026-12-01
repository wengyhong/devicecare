import { getStaffAccess, StaffAccessResult } from '@/auth/get-staff-access';

import { useEffect, useState } from 'react';

type AccessResult = StaffAccessResult | { status: 'error'; message: string };

type SnapShot = {
  token: string;
  result: AccessResult;
};

export function useStaffAccess(accessToken: string | null) {
  const [snapshot, setSnapshot] = useState<SnapShot | null>(null);

  useEffect(() => {
    if (!accessToken) return;

    const controller = new AbortController();

    getStaffAccess(accessToken, controller.signal)
      .then((result) => {
        if (controller.signal.aborted) return;

        setSnapshot({ token: accessToken, result });
      })
      .catch(() => {
        if (controller.signal.aborted) return;

        setSnapshot({
          token: accessToken,
          result: {
            status: 'error',
            message: 'Unable to check staff access. Please try again',
          },
        });
      });

    return () => {
      controller.abort();
    };
  }, [accessToken]);

  if (!accessToken) return { status: 'signed_out' as const };

  if (snapshot?.token !== accessToken) return { status: 'checking' as const };

  return snapshot.result;
}

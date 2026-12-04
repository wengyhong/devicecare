import {
  getRegistrationStores,
  RegistrationStoresResult,
} from '@/devices/get-registration-stores';
import { useEffect, useState } from 'react';

type StoresResult =
  RegistrationStoresResult | { status: 'error'; message: string };

type StoresSnapshot = {
  token: string;
  result: StoresResult;
};

export function useRegistrationStores(accessToken: string | null) {
  const [snapshot, setSnapshot] = useState<StoresSnapshot | null>(null);

  useEffect(() => {
    if (!accessToken) return;

    const controller = new AbortController();

    getRegistrationStores(accessToken, controller.signal)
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
            message: 'Unable to load registration stores. Please try again.',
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

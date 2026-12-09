import { useEffect, useState } from 'react';
import { getPhotoAccessUrl } from '@/attachments/get-photo-access-url';
import type { GetPhotoAccessUrlResult } from '@/attachments/get-photo-access-url';

type PhotoAccessResult =
  GetPhotoAccessUrlResult | { status: 'error'; message: string };

type PhotoAccessSnapshot = { key: string; result: PhotoAccessResult };

export function usePhotoAccessUrl(
  accessToken: string | null,
  claimId: string | null,
  attachmentId: string | null,
  refreshKey = 0,
) {
  const key = JSON.stringify([accessToken, claimId, attachmentId, refreshKey]);
  const [snapshot, setSnapshot] = useState<PhotoAccessSnapshot | null>(null);

  useEffect(() => {
    if (!accessToken || !claimId || !attachmentId) return;

    const controller = new AbortController();
    getPhotoAccessUrl(claimId, attachmentId, accessToken, controller.signal)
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
            message: 'Unable to load photo. Please try again.',
          },
        });
      });

    return () => controller.abort();
  }, [accessToken, claimId, attachmentId, refreshKey, key]);

  if (!accessToken) return { status: 'signed_out' as const };
  if (!claimId || !attachmentId) return { status: 'idle' as const };
  if (snapshot?.key !== key) return { status: 'checking' as const };
  return snapshot.result;
}

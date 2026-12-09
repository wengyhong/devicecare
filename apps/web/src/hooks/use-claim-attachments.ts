import { useEffect, useState } from 'react';
import { getClaimAttachments } from '@/attachments/get-claim-attachments';
import type { GetClaimAttachmentsResult } from '@/attachments/get-claim-attachments';

type AttachmentsResult =
  GetClaimAttachmentsResult | { status: 'error'; message: string };

type AttachmentsSnapshot = { key: string; result: AttachmentsResult };

export function useClaimAttachments(
  accessToken: string | null,
  claimId: string | null,
  refreshKey = 0,
) {
  const key = JSON.stringify([accessToken, claimId, refreshKey]);
  const [snapshot, setSnapshot] = useState<AttachmentsSnapshot | null>(null);

  useEffect(() => {
    if (!accessToken || !claimId) return;

    const controller = new AbortController();
    getClaimAttachments(claimId, accessToken, controller.signal)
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
            message: 'Unable to load claim photos. Please try again.',
          },
        });
      });

    return () => controller.abort();
  }, [accessToken, claimId, refreshKey, key]);

  if (!accessToken) return { status: 'signed_out' as const };
  if (!claimId) return { status: 'idle' as const };
  if (snapshot?.key !== key) return { status: 'checking' as const };
  return snapshot.result;
}

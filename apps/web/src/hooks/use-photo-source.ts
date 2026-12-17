import { useEffect, useState } from 'react';
import { usePhotoCache } from '@/attachments/photo-cache-context';
import { usePhotoAccessUrl } from './use-photo-access-url';

// Authorization is always fresh. Only successfully downloaded image bytes are reused.
export function usePhotoSource(
  accessToken: string | null,
  claimId: string | null,
  attachmentId: string | null,
  refreshKey = 0,
) {
  const cache = usePhotoCache();
  const access = usePhotoAccessUrl(
    accessToken,
    claimId,
    attachmentId,
    refreshKey,
  );
  const signedUrl = access.status === 'ready' ? access.data.url : null;
  const key = JSON.stringify([
    accessToken,
    claimId,
    attachmentId,
    signedUrl,
    refreshKey,
  ]);
  const [snapshot, setSnapshot] = useState<{
    key: string;
    url?: string;
    failed?: boolean;
  } | null>(null);

  useEffect(() => {
    if (!cache || !signedUrl) return;
    let active = true;
    let objectUrl: string | undefined;
    cache.load(JSON.stringify([claimId, attachmentId]), signedUrl).then(
      (blob) => {
        if (!active) return;
        objectUrl = URL.createObjectURL(blob);
        setSnapshot({ key, url: objectUrl });
      },
      () => {
        if (active) setSnapshot({ key, failed: true });
      },
    );
    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [cache, signedUrl, key, claimId, attachmentId]);

  if (access.status !== 'ready' || !cache) return access;
  if (snapshot?.key !== key) return { status: 'checking' as const };
  if (snapshot.failed)
    return {
      status: 'error' as const,
      message:
        'The photo could not be displayed. Reload the photo to request fresh access.',
    };
  return { ...access, data: { ...access.data, url: snapshot.url! } };
}

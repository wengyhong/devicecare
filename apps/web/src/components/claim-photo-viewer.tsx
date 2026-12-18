import { RefreshButton } from './ui/refresh-button';
import { useState } from 'react';
import type { ReactNode } from 'react';
import { usePhotoSource } from '@/hooks/use-photo-source';
import { usePhotoCache } from '@/attachments/photo-cache-context';
import { cn } from '@/lib/utils';

export function ClaimPhotoViewer({
  accessToken,
  claimId,
  attachmentId,
  imageClassName,
}: {
  accessToken: string;
  claimId: string;
  attachmentId: string;
  imageClassName?: string;
}) {
  const [refreshKey, setRefreshKey] = useState(0);
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const cache = usePhotoCache();
  const result = usePhotoSource(accessToken, claimId, attachmentId, refreshKey);
  let content: ReactNode;

  switch (result.status) {
    case 'signed_out':
    case 'idle':
      return null;
    case 'checking':
      content = <p role="status">Loading photo…</p>;
      break;
    case 'invalid':
      content = <p role="alert">The claim or photo ID is invalid.</p>;
      break;
    case 'unauthenticated':
      content = (
        <p role="alert">
          Your session could not be verified. Please sign out and sign in again.
        </p>
      );
      break;
    case 'forbidden':
      content = (
        <p role="alert">You do not have permission to view this photo.</p>
      );
      break;
    case 'not_found':
      content = <p role="alert">No photo was found in your permitted scope.</p>;
      break;
    case 'error':
      content = <p role="alert">{result.message}</p>;
      break;
    case 'ready':
      if (failedUrl === result.data.url) {
        content = (
          <p role="alert">
            The photo could not be displayed. Reload the photo to request fresh
            access.
          </p>
        );
      } else {
        content = (
          <img
            key={result.data.url}
            src={result.data.url}
            alt="Device photo attached to this claim"
            referrerPolicy="no-referrer"
            className={cn(
              'max-h-96 max-w-full justify-self-center rounded-md object-contain',
              imageClassName,
            )}
            onError={() => setFailedUrl(result.data.url)}
          />
        );
      }
      break;
  }

  return (
    <section aria-label="Claim photo" className="mt-4 grid gap-3">
      <div className="flex items-center justify-between gap-3">
        <h3>Claim photo</h3>
        <RefreshButton
          label="Reload photo"
          loading={result.status === 'checking'}
          disabled={result.status === 'checking'}
          onClick={() => {
            cache?.delete(JSON.stringify([claimId, attachmentId]));
            setFailedUrl(null);
            setRefreshKey((current) => current + 1);
          }}
        />
      </div>
      {content}
    </section>
  );
}

import { useState } from 'react';
import type { ReactNode } from 'react';
import { useClaimAttachments } from '@/hooks/use-claim-attachments';
import { Button } from '@/components/ui/button';
import { ClaimPhotoViewer } from './claim-photo-viewer';

export function ClaimAttachmentsPanel({
  accessToken,
  claimId,
  refreshVersion = 0,
}: {
  accessToken: string;
  claimId: string;
  refreshVersion?: number;
}) {
  const [refreshKey, setRefreshKey] = useState(0);
  const [selectedAttachmentId, setSelectedAttachmentId] = useState<
    string | null
  >(null);
  const result = useClaimAttachments(
    accessToken,
    claimId,
    refreshKey + refreshVersion,
  );
  let content: ReactNode;

  switch (result.status) {
    case 'signed_out':
    case 'idle':
      return null;
    case 'checking':
      content = <p role="status">Loading claim photos…</p>;
      break;
    case 'invalid':
      content = <p role="alert">The claim ID is invalid.</p>;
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
        <p role="alert">
          You do not have permission to view this claim's photos.
        </p>
      );
      break;
    case 'not_found':
      content = <p role="alert">No claim was found in your permitted scope.</p>;
      break;
    case 'error':
      content = <p role="alert">{result.message}</p>;
      break;
    case 'ready': {
      const selectedAttachment = result.data.find(
        (attachment) => attachment.id === selectedAttachmentId,
      );
      content =
        result.data.length === 0 ? (
          <p role="status">No photos attached.</p>
        ) : (
          <>
            <ul aria-label="Attached photos" className="grid gap-3">
              {result.data.map((attachment, index) => (
                <li
                  key={attachment.id}
                  className="flex flex-wrap items-center gap-3 rounded-md border border-slate-200 p-3"
                >
                  <span>{attachment.mimeType}</span>
                  <span>{attachment.sizeBytes.toLocaleString()} bytes</span>
                  <time dateTime={attachment.createdAt}>
                    {attachment.createdAt.slice(0, 10)}
                  </time>
                  <Button
                    type="button"
                    variant="outline"
                    aria-pressed={attachment.id === selectedAttachmentId}
                    onClick={() => setSelectedAttachmentId(attachment.id)}
                  >
                    View photo {index + 1}
                  </Button>
                </li>
              ))}
            </ul>
            {selectedAttachment && (
              <ClaimPhotoViewer
                key={selectedAttachment.id}
                accessToken={accessToken}
                claimId={claimId}
                attachmentId={selectedAttachment.id}
              />
            )}
          </>
        );
      break;
    }
  }

  return (
    <section aria-label="Claim photos" className="mt-6 grid gap-3">
      <h3>Claim photos</h3>
      <Button
        type="button"
        variant="outline"
        disabled={result.status === 'checking'}
        onClick={() => setRefreshKey((current) => current + 1)}
      >
        Refresh photos
      </Button>
      {content}
    </section>
  );
}

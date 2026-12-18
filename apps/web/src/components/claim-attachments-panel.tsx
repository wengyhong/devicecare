import { RefreshButton } from './ui/refresh-button';
import { useState } from 'react';
import type { ReactNode } from 'react';
import { useClaimAttachments } from '@/hooks/use-claim-attachments';
import { ClaimPhotoThumbnail } from './claim-photo-thumbnail';
import { ClaimPhotoDialog } from './claim-photo-dialog';
import { PhotoCacheProvider } from './photo-cache-provider';
import { usePhotoCache } from '@/attachments/photo-cache-context';

type Props = {
  accessToken: string;
  claimId: string;
  refreshVersion?: number;
  children?: ReactNode;
};

export function ClaimAttachmentsPanel(props: Props) {
  const cache = usePhotoCache();
  return cache ? (
    <AttachmentsPanel {...props} />
  ) : (
    <PhotoCacheProvider key={props.accessToken}>
      <AttachmentsPanel {...props} />
    </PhotoCacheProvider>
  );
}

function AttachmentsPanel({
  accessToken,
  claimId,
  refreshVersion = 0,
  children,
}: Props) {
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
            <ul
              aria-label="Attached photos"
              className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4"
            >
              {result.data.map((attachment, index) => (
                <ClaimPhotoThumbnail
                  key={`${claimId}:${attachment.id}`}
                  accessToken={accessToken}
                  claimId={claimId}
                  attachment={attachment}
                  index={index}
                  onOpen={() => setSelectedAttachmentId(attachment.id)}
                />
              ))}
            </ul>
            {selectedAttachment && (
              <ClaimPhotoDialog
                key={claimId}
                accessToken={accessToken}
                claimId={claimId}
                attachmentId={selectedAttachment.id}
                index={result.data.indexOf(selectedAttachment)}
                total={result.data.length}
                onClose={() => setSelectedAttachmentId(null)}
                onPrevious={() =>
                  setSelectedAttachmentId(
                    result.data[result.data.indexOf(selectedAttachment) - 1]
                      ?.id ?? selectedAttachment.id,
                  )
                }
                onNext={() =>
                  setSelectedAttachmentId(
                    result.data[result.data.indexOf(selectedAttachment) + 1]
                      ?.id ?? selectedAttachment.id,
                  )
                }
              />
            )}
          </>
        );
      break;
    }
  }

  return (
    <section aria-label="Claim photos" className="mt-6 grid gap-3">
      <div className="flex items-center justify-between gap-3">
        <h3>Claim photos</h3>
        <RefreshButton
          label="Refresh photos"
          loading={result.status === 'checking'}
          disabled={result.status === 'checking'}
          onClick={() => setRefreshKey((current) => current + 1)}
        />
      </div>
      {children && (
        <div className="flex justify-center px-2 py-4 sm:px-6">{children}</div>
      )}
      {content}
    </section>
  );
}

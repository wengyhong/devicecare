import { useEffect, useRef, useState } from 'react';
import { Image, ImageOff } from 'lucide-react';
import type { ClaimAttachment } from '@/attachments/claim-attachment';
import { usePhotoSource } from '@/hooks/use-photo-source';

type Props = {
  accessToken: string;
  claimId: string;
  attachment: ClaimAttachment;
  index: number;
  onOpen: () => void;
};

export function ClaimPhotoThumbnail({
  accessToken,
  claimId,
  attachment,
  index,
  onOpen,
}: Props) {
  const trigger = useRef<HTMLButtonElement>(null);
  const [visible, setVisible] = useState(false);
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  useEffect(() => {
    const element = trigger.current;
    if (!element) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setVisible(true);
          observer.disconnect();
        }
      },
      { rootMargin: '150px' },
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const result = usePhotoSource(
    visible ? accessToken : null,
    visible ? claimId : null,
    visible ? attachment.id : null,
  );
  const ready = result.status === 'ready' && result.data.url !== failedUrl;
  const loading = !visible || result.status === 'checking';

  return (
    <li className="min-w-0 overflow-hidden rounded-xl border border-border bg-surface">
      <button
        ref={trigger}
        type="button"
        aria-label={`View photo ${index + 1}`}
        aria-haspopup="dialog"
        title={`Open photo ${index + 1} full size`}
        onClick={onOpen}
        className="group block w-full text-left"
      >
        <span className="relative block aspect-[4/3] overflow-hidden bg-surface-subtle">
          {ready && result.status === 'ready' ? (
            <img
              src={result.data.url}
              alt={`Photo ${index + 1} thumbnail`}
              loading="lazy"
              decoding="async"
              referrerPolicy="no-referrer"
              className="absolute inset-0 h-full w-full object-cover transition-transform motion-safe:group-hover:scale-105"
              onError={() => setFailedUrl(result.data.url)}
            />
          ) : (
            <span
              aria-hidden="true"
              className="absolute inset-0 flex flex-col items-center justify-center gap-2 p-3 text-center text-muted-foreground"
            >
              {loading ? <Image size={28} /> : <ImageOff size={28} />}
              <span className="text-xs">
                {loading
                  ? 'Loading preview…'
                  : 'Preview unavailable — open to retry'}
              </span>
            </span>
          )}
        </span>
        <span className="block px-3 pt-3 font-medium">Photo {index + 1}</span>
      </button>
      <div className="grid gap-1 px-3 pt-1 pb-3 text-xs text-muted-foreground">
        <p>
          {attachment.mimeType} · {attachment.sizeBytes.toLocaleString()} bytes
        </p>
        <time dateTime={attachment.createdAt}>
          {attachment.createdAt.slice(0, 10)}
        </time>
      </div>
    </li>
  );
}

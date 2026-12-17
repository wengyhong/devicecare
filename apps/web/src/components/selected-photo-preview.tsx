import { useState } from 'react';
import { ImageOff } from 'lucide-react';

export function SelectedPhotoPreview({
  url,
  filename,
  index,
}: {
  url: string;
  filename: string;
  index: number;
}) {
  const [failed, setFailed] = useState(false);
  const className =
    'h-16 w-16 shrink-0 rounded-lg border border-border object-cover';
  return failed ? (
    <span
      role="img"
      aria-label={`Preview unavailable for selected photo ${index + 1}`}
      title={filename}
      className={`${className} flex items-center justify-center text-muted-foreground`}
    >
      <ImageOff aria-hidden="true" size={22} />
    </span>
  ) : (
    <img
      src={url}
      alt={`Selected photo ${index + 1}`}
      title={filename}
      className={className}
      onError={() => setFailed(true)}
    />
  );
}

import { useCallback, useEffect, useId, useRef, useState } from 'react';
import type { SubmitEvent } from 'react';
import { Button } from '@/components/ui/button';
import { validatePhotoSize } from '@/attachments/validate-photo-size';
import { uploadClaimPhoto } from '@/attachments/upload-claim-photo';
import { SelectedPhotoPreview } from './selected-photo-preview';

type Props = {
  claimId: string;
  accessToken: string;
  onUploaded?: () => void;
};

const failureMessages = {
  invalid: 'Check the selected photo and try again.',
  too_large: 'Photo must not exceed 5 MiB.',
  unsupported_type: 'Choose a JPEG, PNG, or WebP photo.',
  unauthenticated: 'Your session could not be verified. Please sign in again.',
  forbidden: 'You do not have permission to upload photos to this claim.',
  not_found:
    'The claim could not be found in your permitted scope. Refresh the claim before trying again.',
  conflict:
    'The claim has changed or no longer accepts photos. Refresh the claim before trying again.',
};

type UploadItem = {
  file: File;
  previewUrl?: string;
  status:
    | 'selected'
    | 'uploading'
    | 'uploaded'
    | 'failed'
    | 'unconfirmed'
    | 'not_sent';
};

function validateFiles(files: File[]) {
  for (const file of files) {
    const message =
      validatePhotoSize(file) ??
      (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)
        ? failureMessages.unsupported_type
        : null);
    if (message)
      return files.length === 1 ? message : `${file.name}: ${message}`;
  }
  return null;
}

export function ClaimPhotoUploadForm({
  claimId,
  accessToken,
  onUploaded,
}: Props) {
  const titleId = useId();
  const fileId = useId();
  const helpId = useId();
  const errorId = useId();
  const [items, setItems] = useState<UploadItem[]>([]);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [requiresRefresh, setRequiresRefresh] = useState(false);
  const inFlight = useRef(false);
  const mounted = useRef(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const previewUrls = useRef<string[]>([]);
  const clearPreviews = useCallback(() => {
    for (const url of previewUrls.current) URL.revokeObjectURL(url);
    previewUrls.current = [];
  }, []);
  const disabled = pending || requiresRefresh;
  const confirmedCount = items.filter(
    (item) => item.status === 'uploaded',
  ).length;

  function updateItem(index: number, status: UploadItem['status']) {
    setItems((current) =>
      current.map((item, position) =>
        position === index ? { ...item, status } : item,
      ),
    );
  }

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      clearPreviews();
    };
  }, [clearPreviews]);

  async function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (items.length === 0 || disabled || inFlight.current) return;

    const validationError = validateFiles(items.map((item) => item.file));
    if (validationError) {
      setErrorMessage(validationError);
      return;
    }

    inFlight.current = true;
    setPending(true);
    setErrorMessage(null);
    let confirmed = 0;

    try {
      for (let index = 0; index < items.length; index++) {
        const { file } = items[index];
        updateItem(index, 'uploading');
        let message: string | null = null;
        try {
          // Sequential on purpose: stop the batch at the first failure.
          const result = await uploadClaimPhoto(claimId, file, accessToken);
          if (!mounted.current) return;
          if (result.status === 'uploaded') {
            updateItem(index, 'uploaded');
            confirmed++;
            continue;
          }
          updateItem(index, 'failed');
          message = failureMessages[result.status];
          if (
            confirmed > 0 ||
            !['invalid', 'too_large', 'unsupported_type'].includes(
              result.status,
            )
          ) {
            setRequiresRefresh(true);
          }
        } catch {
          if (!mounted.current) return;
          updateItem(index, 'unconfirmed');
          message =
            'Unable to confirm photo upload. Refresh the photo list before trying again.';
          setRequiresRefresh(true);
        }
        setErrorMessage(
          items.length === 1 ? message : `${file.name}: ${message}`,
        );
        setItems((current) =>
          current.map((item, position) =>
            position > index ? { ...item, status: 'not_sent' } : item,
          ),
        );
        break;
      }
      if (confirmed === items.length) {
        if (fileInput.current) fileInput.current.value = '';
        clearPreviews();
        setItems([]);
        setErrorMessage(null);
        setRequiresRefresh(false);
      }
    } finally {
      inFlight.current = false;
      if (mounted.current) setPending(false);
    }

    if (confirmed > 0 && mounted.current) onUploaded?.();
  }

  return (
    <form
      aria-labelledby={titleId}
      onSubmit={handleSubmit}
      aria-busy={pending}
      className="grid w-full min-w-0 max-w-sm gap-3 self-start rounded-xl border border-border bg-surface-subtle p-4 text-sm"
    >
      <h3 id={titleId}>Upload claim photos</h3>
      {pending && (
        <p role="status">
          {confirmedCount} of {items.length} photos uploaded. Uploading…
        </p>
      )}
      <div className="grid gap-1">
        <label htmlFor={fileId}>Photos</label>
        <input
          ref={fileInput}
          id={fileId}
          name="file"
          type="file"
          multiple
          accept="image/jpeg,image/png,image/webp"
          required
          disabled={disabled}
          aria-describedby={errorMessage ? `${helpId} ${errorId}` : helpId}
          aria-invalid={errorMessage !== null}
          onChange={(event) => {
            const selected = Array.from(event.currentTarget.files ?? []);
            clearPreviews();
            const nextItems: UploadItem[] = selected.map((file) => {
              const previewUrl =
                validateFiles([file]) === null
                  ? URL.createObjectURL(file)
                  : undefined;
              if (previewUrl) previewUrls.current.push(previewUrl);
              return { file, previewUrl, status: 'selected' };
            });
            setItems(nextItems);
            setErrorMessage(validateFiles(selected));
          }}
          className="w-full min-w-0 form-control"
        />
        <p id={helpId} className="text-xs text-muted-foreground">
          JPEG, PNG, or WebP. Maximum 5 MiB per photo.
        </p>
      </div>
      {items.some((item) => item.previewUrl) && (
        <div
          role="group"
          aria-label="Selected photo previews"
          className="flex max-h-40 flex-wrap gap-2 overflow-y-auto"
        >
          {items.map(
            (item, index) =>
              item.previewUrl && (
                <SelectedPhotoPreview
                  key={item.previewUrl}
                  url={item.previewUrl}
                  filename={item.file.name}
                  index={index}
                />
              ),
          )}
        </div>
      )}
      {errorMessage && (
        <p id={errorId} role="alert">
          {errorMessage}
        </p>
      )}
      {items.length > 1 &&
        errorMessage &&
        items.some((item) => item.status !== 'selected') && (
          <p className="text-xs text-muted-foreground">
            {confirmedCount} of {items.length} photos uploaded. Upload stopped.
            Remaining photos were not sent.
            {requiresRefresh
              ? ' Refresh the claim before uploading again.'
              : ' Choose corrected photos before trying again.'}
          </p>
        )}
      {!disabled && items.length > 0 && errorMessage === null && (
        <Button type="submit" className="justify-self-start">
          Upload photos
        </Button>
      )}
    </form>
  );
}

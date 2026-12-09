import { useEffect, useId, useRef, useState } from 'react';
import type { SubmitEvent } from 'react';
import { Button } from '@/components/ui/button';
import { validatePhotoSize } from '@/attachments/validate-photo-size';
import { uploadClaimPhoto } from '@/attachments/upload-claim-photo';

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

export function ClaimPhotoUploadForm({
  claimId,
  accessToken,
  onUploaded,
}: Props) {
  const titleId = useId();
  const fileId = useId();
  const helpId = useId();
  const errorId = useId();
  const [file, setFile] = useState<File | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [uploaded, setUploaded] = useState(false);
  const [requiresRefresh, setRequiresRefresh] = useState(false);
  const inFlight = useRef(false);
  const mounted = useRef(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const disabled = pending || uploaded || requiresRefresh;

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  async function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!file || disabled || inFlight.current) return;

    const sizeError = validatePhotoSize(file);
    if (sizeError) {
      setErrorMessage(sizeError);
      return;
    }

    inFlight.current = true;
    setPending(true);
    setErrorMessage(null);
    let confirmed = false;

    try {
      const result = await uploadClaimPhoto(claimId, file, accessToken);
      if (!mounted.current) return;
      if (result.status === 'uploaded') {
        setUploaded(true);
        confirmed = true;
      } else {
        setErrorMessage(failureMessages[result.status]);
        if (
          !['invalid', 'too_large', 'unsupported_type'].includes(result.status)
        ) {
          setRequiresRefresh(true);
        }
      }
    } catch {
      if (mounted.current) {
        setErrorMessage(
          'Unable to confirm photo upload. Refresh the photo list before trying again.',
        );
        setRequiresRefresh(true);
      }
    } finally {
      inFlight.current = false;
      if (mounted.current) setPending(false);
    }

    if (confirmed && mounted.current) onUploaded?.();
  }

  return (
    <form
      aria-labelledby={titleId}
      onSubmit={handleSubmit}
      aria-busy={pending}
      className="grid gap-3"
    >
      <h3 id={titleId}>Upload claim photo</h3>
      {uploaded && <p role="status">Photo upload confirmed.</p>}
      <div className="grid gap-1">
        <label htmlFor={fileId}>Photo</label>
        <input
          ref={fileInput}
          id={fileId}
          name="file"
          type="file"
          accept="image/jpeg,image/png,image/webp"
          required
          disabled={disabled}
          aria-describedby={errorMessage ? `${helpId} ${errorId}` : helpId}
          aria-invalid={errorMessage !== null}
          onChange={(event) => {
            const selected = event.currentTarget.files?.[0] ?? null;
            setFile(selected);
            setErrorMessage(selected ? validatePhotoSize(selected) : null);
          }}
          className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500"
        />
        <p id={helpId}>JPEG, PNG, or WebP. Maximum 5 MiB per photo.</p>
      </div>
      {errorMessage && (
        <p id={errorId} role="alert">
          {errorMessage}
        </p>
      )}
      {file && <p>Selected photo: {file.name}</p>}
      <Button
        type="submit"
        disabled={disabled || file === null || errorMessage !== null}
      >
        {pending ? 'Uploading photo…' : 'Upload photo'}
      </Button>
      {uploaded && (
        <Button
          type="button"
          variant="outline"
          onClick={() => {
            if (fileInput.current) fileInput.current.value = '';
            setFile(null);
            setUploaded(false);
            setErrorMessage(null);
          }}
        >
          Upload another photo
        </Button>
      )}
    </form>
  );
}

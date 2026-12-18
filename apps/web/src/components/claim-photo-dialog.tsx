import { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronLeft, ChevronRight, X } from 'lucide-react';
import { Button } from './ui/button';
import { ClaimPhotoViewer } from './claim-photo-viewer';

type Props = {
  accessToken: string;
  claimId: string;
  attachmentId: string;
  index: number;
  total: number;
  onClose: () => void;
  onPrevious: () => void;
  onNext: () => void;
};

export function ClaimPhotoDialog({
  accessToken,
  claimId,
  attachmentId,
  index,
  total,
  onClose,
  onPrevious,
  onNext,
}: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const titleId = useId();
  const [actualSize, setActualSize] = useState(false);
  const previous = () => {
    if (index === 0) return;
    setActualSize(false);
    onPrevious();
  };
  const next = () => {
    if (index === total - 1) return;
    setActualSize(false);
    onNext();
  };

  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    const previousOverflow = document.body.style.overflow;
    const previousFocus =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    element.showModal();
    document.body.style.overflow = 'hidden';
    closeButton.current?.focus();
    return () => {
      element.close();
      document.body.style.overflow = previousOverflow;
      if (previousFocus?.isConnected)
        previousFocus.focus({ preventScroll: true });
    };
  }, []);

  return createPortal(
    <dialog
      ref={dialog}
      className="photo-dialog"
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onKeyDown={(event) => {
        if (event.altKey || event.ctrlKey || event.metaKey) return;
        if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
          event.preventDefault();
          if (event.key === 'ArrowLeft') previous();
          else next();
          return;
        }
        if (event.key !== 'Tab') return;
        const buttons = event.currentTarget.querySelectorAll<HTMLButtonElement>(
          'button:not(:disabled)',
        );
        const first = buttons[0];
        const last = buttons[buttons.length - 1];
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last?.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first?.focus();
        }
      }}
      onClick={(event) => {
        if (event.target !== event.currentTarget) return;
        const bounds = event.currentTarget.getBoundingClientRect();
        if (
          event.clientX < bounds.left ||
          event.clientX > bounds.right ||
          event.clientY < bounds.top ||
          event.clientY > bounds.bottom
        )
          onClose();
      }}
    >
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h2 id={titleId}>
          Photo {index + 1} of {total}
        </h2>
        <div className="flex items-center gap-3">
          <Button
            type="button"
            variant="outline"
            aria-pressed={actualSize}
            onClick={() => setActualSize((current) => !current)}
          >
            {actualSize ? 'Fit to screen' : 'Actual size'}
          </Button>
          <Button
            ref={closeButton}
            type="button"
            variant="outline"
            aria-label="Close photo"
            title="Close photo"
            className="h-10 w-10 shrink-0 p-0"
            onClick={onClose}
          >
            <X aria-hidden="true" size={18} />
          </Button>
        </div>
      </div>
      <nav
        aria-label="Photo navigation"
        className="flex items-center justify-between gap-3"
      >
        <Button
          type="button"
          variant="outline"
          disabled={index === 0}
          onClick={previous}
        >
          <ChevronLeft aria-hidden="true" size={18} /> Previous
        </Button>
        <Button
          type="button"
          variant="outline"
          disabled={index === total - 1}
          onClick={next}
        >
          Next <ChevronRight aria-hidden="true" size={18} />
        </Button>
      </nav>
      <ClaimPhotoViewer
        key={attachmentId}
        accessToken={accessToken}
        claimId={claimId}
        attachmentId={attachmentId}
        imageClassName={
          actualSize ? 'max-h-none max-w-none' : 'max-h-[calc(100dvh-20rem)]'
        }
      />
    </dialog>,
    document.body,
  );
}

import { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Trash2 } from 'lucide-react';
import type { ReplyDraft } from '@/ai/reply-draft';
import { deleteReplyDraft } from '@/ai/delete-reply-draft';
import { Button } from './ui/button';

type Props = {
  draft: ReplyDraft;
  accessToken: string;
  disabled: boolean;
  onDeleted: () => void;
  onRefresh: () => void;
  onSavingChange: (saving: boolean) => void;
};
const failureMessages = {
  invalid:
    'The deletion request is invalid. Refresh drafts before trying again.',
  unauthenticated: 'Your session could not be verified. Please sign in again.',
  forbidden: 'You do not have permission to delete this draft.',
  not_found: 'The draft was not found in your permitted scope. Refresh drafts.',
  conflict: 'This draft changed. Refresh drafts before deleting it.',
};

export function DeleteReplyDraftControl({
  draft,
  accessToken,
  disabled,
  onDeleted,
  onRefresh,
  onSavingChange,
}: Props) {
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [requiresRefresh, setRequiresRefresh] = useState(false);
  const activeRequest = useRef<AbortController | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const titleId = useId();
  const warningId = useId();

  useEffect(() => () => activeRequest.current?.abort(), []);
  useEffect(() => {
    const element = dialog.current;
    if (!open || !element) return;
    const previousFocus =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    element.showModal();
    cancel.current?.focus();
    return () => {
      element.close();
      if (previousFocus?.isConnected)
        previousFocus.focus({ preventScroll: true });
    };
  }, [open]);

  async function confirmDelete() {
    if (activeRequest.current || requiresRefresh || disabled) return;
    const controller = new AbortController();
    activeRequest.current = controller;
    setPending(true);
    setErrorMessage(null);
    onSavingChange(true);
    let deleted = false;
    try {
      const result = await deleteReplyDraft(
        draft.claimId,
        draft.id,
        draft.version,
        accessToken,
        controller.signal,
      );
      if (controller.signal.aborted) return;
      if (result === 'deleted') {
        deleted = true;
        setOpen(false);
      } else {
        setErrorMessage(failureMessages[result]);
        setRequiresRefresh(true);
      }
    } catch {
      if (!controller.signal.aborted)
        setErrorMessage(
          'Unable to confirm draft deletion. Refresh drafts or retry deleting this draft.',
        );
    } finally {
      if (activeRequest.current === controller) activeRequest.current = null;
      if (!controller.signal.aborted) {
        setPending(false);
        onSavingChange(false);
      }
    }
    if (deleted && !controller.signal.aborted) onDeleted();
  }

  return (
    <>
      <Button
        type="button"
        variant="outline"
        className="h-8 px-3 text-xs text-danger"
        disabled={disabled}
        onClick={() => setOpen(true)}
      >
        <Trash2 aria-hidden="true" size={14} /> Delete draft
      </Button>
      {open &&
        createPortal(
          <dialog
            ref={dialog}
            role="alertdialog"
            tabIndex={-1}
            aria-labelledby={titleId}
            aria-describedby={warningId}
            aria-busy={pending}
            className="fixed inset-0 m-auto max-h-[calc(100dvh-2rem)] w-[min(28rem,calc(100vw-2rem))] overflow-auto rounded-xl border border-border bg-surface p-6 text-foreground shadow-xl backdrop:bg-black/50"
            onCancel={(event) => {
              event.preventDefault();
              if (!pending) setOpen(false);
            }}
            onKeyDown={(event) => {
              if (
                event.key !== 'Tab' ||
                event.ctrlKey ||
                event.altKey ||
                event.metaKey
              )
                return;
              const buttons =
                event.currentTarget.querySelectorAll<HTMLButtonElement>(
                  'button:not(:disabled)',
                );
              if (buttons.length === 0) {
                event.preventDefault();
                event.currentTarget.focus();
                return;
              }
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
          >
            <h3 id={titleId}>Delete draft?</h3>
            <p id={warningId} className="mt-3 text-sm">
              Are you sure you want to delete this draft? This action cannot be
              undone.
            </p>
            <p className="mt-3 break-words text-sm font-medium">
              {draft.subject}
            </p>
            {errorMessage && (
              <p role="alert" className="mt-3 text-sm">
                {errorMessage}
              </p>
            )}
            <div className="mt-5 flex flex-wrap justify-end gap-2">
              <Button
                ref={cancel}
                type="button"
                variant="outline"
                disabled={pending}
                onClick={() => setOpen(false)}
              >
                Cancel
              </Button>
              {requiresRefresh ? (
                <Button
                  type="button"
                  onClick={() => {
                    setOpen(false);
                    onRefresh();
                  }}
                >
                  Refresh drafts
                </Button>
              ) : (
                <Button
                  type="button"
                  className="bg-danger text-white hover:bg-red-800"
                  disabled={pending}
                  onClick={() => void confirmDelete()}
                >
                  {pending ? 'Deleting…' : 'Delete draft'}
                </Button>
              )}
            </div>
          </dialog>,
          document.body,
        )}
    </>
  );
}

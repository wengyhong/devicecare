import { RefreshButton } from './ui/refresh-button';
import { useId, useState } from 'react';
import type { SubmitEvent } from 'react';
import { updateReplyDraftSchema } from '@/ai/reply-draft';
import type { ReplyDraft } from '@/ai/reply-draft';
import { replyDraftReferenceLabel } from '@/ai/reply-draft-reference-label';
import { useUpdateReplyDraft } from '@/hooks/use-update-reply-draft';
import { Button } from './ui/button';

type Props = {
  draft: ReplyDraft;
  accessToken: string;
  onSaved: () => void;
  onCancel: () => void;
  onRefresh: () => void;
  onSavingChange: (saving: boolean) => void;
};

export function ReplyDraftEditForm({
  draft,
  accessToken,
  onSaved,
  onCancel,
  onRefresh,
  onSavingChange,
}: Props) {
  const id = useId();
  const [subject, setSubject] = useState(draft.subject);
  const [body, setBody] = useState(draft.body);
  const [selected, setSelected] = useState(draft.references.map(() => true));
  const [validationMessage, setValidationMessage] = useState<string | null>(
    null,
  );
  const edit = useUpdateReplyDraft(draft, accessToken, onSaved, onSavingChange);
  const disabled = edit.pending || edit.requiresRefresh || draft.isOutdated;
  const controlClassName = 'min-w-0 form-control';

  async function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (disabled) return;
    const result = updateReplyDraftSchema.safeParse({
      subject,
      body,
      references: draft.references.filter(
        (_reference, index) => selected[index],
      ),
      expectedVersion: draft.version,
    });
    if (!result.success) {
      setValidationMessage(
        'Enter a subject of 1–200 characters, a reply of 1–6000 characters, and select at least one source.',
      );
      return;
    }
    setValidationMessage(null);
    await edit.save(result.data);
  }

  return (
    <form
      aria-labelledby={`${id}-title`}
      onSubmit={(event) => {
        void handleSubmit(event);
      }}
      className="grid min-w-0 gap-3"
      aria-busy={edit.pending}
    >
      <h5 id={`${id}-title`}>Edit reply draft</h5>
      <p className="text-xs text-muted-foreground">
        Saving changes requires a new human review.
      </p>
      <fieldset disabled={disabled} className="grid min-w-0 gap-3">
        <legend className="sr-only">Reply content</legend>
        <label htmlFor={`${id}-subject`}>Subject</label>
        <input
          id={`${id}-subject`}
          value={subject}
          onChange={(event) => setSubject(event.target.value)}
          required
          maxLength={200}
          className={controlClassName}
        />
        <label htmlFor={`${id}-body`}>Reply</label>
        <textarea
          id={`${id}-body`}
          value={body}
          onChange={(event) => setBody(event.target.value)}
          required
          maxLength={6000}
          rows={8}
          className={controlClassName}
        />
        <fieldset className="grid min-w-0 gap-2">
          <legend>Sources supporting this reply</legend>
          <p className="text-sm text-muted-foreground">
            Keep the sources that support your edited wording. Generate a new
            draft if different source material is needed.
          </p>
          {draft.references.map((reference, index) => (
            <label
              key={index}
              className="flex min-w-0 items-start gap-2 break-words"
            >
              <input
                type="checkbox"
                checked={selected[index]}
                onChange={(event) =>
                  setSelected((current) =>
                    current.map((value, position) =>
                      position === index ? event.target.checked : value,
                    ),
                  )
                }
              />
              <span className="min-w-0 break-words">
                {replyDraftReferenceLabel(reference)}
              </span>
            </label>
          ))}
        </fieldset>
        <Button type="submit" className="justify-self-start">
          {edit.pending ? 'Saving reply…' : 'Save changes'}
        </Button>
      </fieldset>
      {validationMessage && <p role="alert">{validationMessage}</p>}
      {edit.errorMessage && <p role="alert">{edit.errorMessage}</p>}
      {edit.requiresRefresh && (
        <RefreshButton
          label="Refresh before editing again"
          onClick={onRefresh}
        />
      )}
      <Button
        type="button"
        variant="outline"
        className="justify-self-start"
        disabled={edit.pending}
        onClick={onCancel}
      >
        Cancel editing
      </Button>
    </form>
  );
}

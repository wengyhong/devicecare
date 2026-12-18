import { RefreshButton } from './ui/refresh-button';
import { useRef, useState } from 'react';
import type { ReactNode } from 'react';
import type { ReplyDraft } from '@/ai/reply-draft';
import { useReplyDrafts } from '@/hooks/use-reply-drafts';
import { useCreateReplyDraft } from '@/hooks/use-create-reply-draft';
import { Button } from './ui/button';
import { ReplyDraftEditForm } from './reply-draft-edit-form';
import { ReplyDraftReviewControl } from './reply-draft-review-control';
import { replyDraftReferenceLabel } from '@/ai/reply-draft-reference-label';
import { ReplyDraftPreview } from './reply-draft-preview';
import { CopyReplyButton } from './copy-reply-button';
import { DeleteReplyDraftControl } from './delete-reply-draft-control';

type Props = { accessToken: string | null; claimId: string | null };

function reviewLabel(draft: ReplyDraft): string {
  if (draft.isOutdated) return 'Outdated — regenerate before review';
  if (draft.reviewStatus === 'REVIEWED') return 'Reviewed';
  return 'Pending review';
}

export function ReplyDraftsPanel({ accessToken, claimId }: Props) {
  return (
    <ReplyDraftsContent
      key={JSON.stringify([accessToken, claimId])}
      accessToken={accessToken}
      claimId={claimId}
    />
  );
}

function ReplyDraftsContent({ accessToken, claimId }: Props) {
  const section = useRef<HTMLElement>(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [savedEdit, setSavedEdit] = useState(false);
  const result = useReplyDrafts(accessToken, claimId, refreshKey);
  const generation = useCreateReplyDraft(accessToken, claimId, () => {
    setRefreshKey((current) => current + 1);
  });
  const generating = generation.state.status === 'pending';
  const busy = generating || generation.state.status === 'saving';
  function refreshDrafts() {
    generation.reset();
    setEditingId(null);
    setSavedEdit(false);
    setRefreshKey((current) => current + 1);
  }
  let content: ReactNode;

  switch (result.status) {
    case 'signed_out':
    case 'idle':
      return null;
    case 'checking':
      content = <p role="status">Loading reply drafts…</p>;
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
          You do not have permission to view reply drafts for this claim.
        </p>
      );
      break;
    case 'not_found':
      content = <p role="alert">No claim was found in your permitted scope.</p>;
      break;
    case 'error':
      content = <p role="alert">{result.message}</p>;
      break;
    case 'ready':
      content =
        result.data.length === 0 ? (
          <p role="status">No reply drafts saved.</p>
        ) : (
          <ol className="grid w-full min-w-0 max-w-3xl justify-self-center gap-3">
            {result.data.map((draft) => (
              <li key={draft.id}>
                <article
                  aria-label={draft.subject}
                  className="grid min-w-0 gap-3 rounded-xl border border-border bg-surface p-4 sm:p-5"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <h4 className="min-w-0 flex-1 break-words font-medium">
                      {draft.subject}
                    </h4>
                    <span className="rounded-full bg-surface-subtle px-2 py-1 text-xs font-medium">
                      {reviewLabel(draft)}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                    <span>
                      {draft.mode === 'mock'
                        ? 'Mock reply draft'
                        : 'AI-generated reply draft'}{' '}
                    </span>
                    <span>
                      Created{' '}
                      <time dateTime={draft.createdAt}>
                        {new Date(draft.createdAt).toLocaleString()}
                      </time>
                    </span>
                    {draft.reviewedAt && !draft.isOutdated && (
                      <span>
                        Reviewed{' '}
                        <time dateTime={draft.reviewedAt}>
                          {new Date(draft.reviewedAt).toLocaleString()}
                        </time>
                      </span>
                    )}
                  </div>
                  {editingId !== draft.id && (
                    <ReplyDraftPreview body={draft.body} />
                  )}
                  <details className="min-w-0 text-xs text-muted-foreground">
                    <summary className="w-fit cursor-pointer">
                      Sources for staff review
                    </summary>
                    <ul className="mt-2 list-disc space-y-1 pl-5">
                      {draft.references.map((reference, index) => (
                        <li key={index} className="break-words">
                          {replyDraftReferenceLabel(reference)}
                        </li>
                      ))}
                    </ul>
                  </details>
                  {editingId === draft.id && accessToken ? (
                    <ReplyDraftEditForm
                      key={`${draft.id}:${draft.version}:${accessToken}`}
                      draft={draft}
                      accessToken={accessToken}
                      onSavingChange={setSaving}
                      onSaved={() => {
                        setEditingId(null);
                        setSavedEdit(true);
                        setRefreshKey((current) => current + 1);
                      }}
                      onCancel={() => setEditingId(null)}
                      onRefresh={refreshDrafts}
                    />
                  ) : (
                    <div className="flex flex-wrap items-start gap-2">
                      <Button
                        type="button"
                        variant="outline"
                        className="h-8 justify-self-start px-3 text-xs"
                        disabled={draft.isOutdated || busy || saving}
                        onClick={() => {
                          setSavedEdit(false);
                          setEditingId(draft.id);
                        }}
                      >
                        Edit draft
                      </Button>
                      {!draft.isOutdated &&
                        draft.reviewStatus === 'REVIEWED' && (
                          <CopyReplyButton
                            key={`${draft.id}:${draft.version}`}
                            body={draft.body}
                            disabled={busy || saving}
                          />
                        )}
                      {accessToken && (
                        <DeleteReplyDraftControl
                          key={`delete:${draft.id}:${draft.version}:${accessToken}`}
                          draft={draft}
                          accessToken={accessToken}
                          disabled={busy || saving || editingId !== null}
                          onSavingChange={setSaving}
                          onRefresh={refreshDrafts}
                          onDeleted={() => {
                            setSavedEdit(false);
                            setRefreshKey((current) => current + 1);
                            section.current?.focus({ preventScroll: true });
                          }}
                        />
                      )}
                    </div>
                  )}
                  {accessToken &&
                    !draft.isOutdated &&
                    draft.reviewStatus === 'PENDING_REVIEW' &&
                    editingId !== draft.id && (
                      <ReplyDraftReviewControl
                        key={`review:${draft.id}:${draft.version}:${accessToken}`}
                        draft={draft}
                        accessToken={accessToken}
                        disabled={busy || saving || editingId !== null}
                        onSavingChange={setSaving}
                        onReviewed={() => {
                          setSavedEdit(false);
                          setRefreshKey((current) => current + 1);
                        }}
                        onRefresh={refreshDrafts}
                      />
                    )}
                </article>
              </li>
            ))}
          </ol>
        );
      break;
  }

  return (
    <section
      ref={section}
      tabIndex={-1}
      aria-label="Customer reply drafts"
      aria-busy={result.status === 'checking' || busy || saving}
      className="mt-6 grid min-w-0 gap-3 outline-none"
    >
      <div className="flex items-center justify-between gap-3">
        <h3>Customer reply drafts</h3>
        <RefreshButton
          label="Refresh drafts"
          loading={result.status === 'checking'}
          disabled={result.status === 'checking' || busy || saving}
          onClick={refreshDrafts}
        />
      </div>
      <p className="text-sm text-muted-foreground">
        Review drafts against the claim record before use. No message is sent.
      </p>
      <Button
        type="button"
        className="my-2 justify-self-center"
        disabled={
          result.status !== 'ready' || busy || saving || editingId !== null
        }
        onClick={() => {
          void generation.generate();
        }}
      >
        {generating ? 'Generating reply draft…' : 'Generate reply draft'}
      </Button>
      {generating && (
        <p role="status">Generating a reply draft for staff review…</p>
      )}
      {generation.state.status === 'error' && (
        <p role="alert">{generation.state.message}</p>
      )}
      {generation.preview && (
        <article
          aria-label="Unsaved reply draft"
          className="grid w-full min-w-0 max-w-3xl justify-self-center gap-3 rounded-xl border border-border bg-surface p-4 sm:p-5"
        >
          <div className="flex flex-wrap items-start justify-between gap-2">
            <h4 className="min-w-0 flex-1 break-words font-medium">
              {generation.preview.subject}
            </h4>
            <span className="rounded-full bg-surface-subtle px-2 py-1 text-xs">
              Unsaved draft
            </span>
          </div>
          <p className="text-xs text-muted-foreground">
            {generation.preview.mode === 'mock'
              ? 'Mock reply draft'
              : 'AI-generated reply draft'}
          </p>
          <ReplyDraftPreview
            key={generation.preview.id}
            body={generation.preview.body}
          />
          <details className="text-xs text-muted-foreground">
            <summary className="w-fit cursor-pointer">
              Sources for staff review
            </summary>
            <ul className="mt-2 list-disc space-y-1 pl-5">
              {generation.preview.references.map((reference, index) => (
                <li key={index} className="break-words">
                  {replyDraftReferenceLabel(reference)}
                </li>
              ))}
            </ul>
          </details>
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              className="h-8 px-3 text-xs"
              disabled={busy}
              onClick={() => void generation.save()}
            >
              {generation.state.status === 'saving'
                ? 'Saving draft…'
                : 'Save draft'}
            </Button>
            <Button
              type="button"
              variant="outline"
              className="h-8 px-3 text-xs"
              disabled={busy}
              onClick={generation.reset}
            >
              Discard draft
            </Button>
          </div>
        </article>
      )}
      {savedEdit && (
        <p role="status">Changes saved. This draft requires review.</p>
      )}
      {content}
    </section>
  );
}

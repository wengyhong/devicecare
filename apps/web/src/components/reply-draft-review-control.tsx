import { RefreshButton } from './ui/refresh-button';
import { useState } from 'react';
import type { ReplyDraft } from '@/ai/reply-draft';
import { useReviewReplyDraft } from '@/hooks/use-review-reply-draft';
import { Button } from './ui/button';

type Props = {
  draft: ReplyDraft;
  accessToken: string;
  disabled: boolean;
  onReviewed: () => void;
  onRefresh: () => void;
  onSavingChange: (saving: boolean) => void;
};

export function ReplyDraftReviewControl({
  draft,
  accessToken,
  disabled,
  onReviewed,
  onRefresh,
  onSavingChange,
}: Props) {
  const [confirmed, setConfirmed] = useState(false);
  const review = useReviewReplyDraft(
    draft,
    accessToken,
    onReviewed,
    onSavingChange,
  );
  const unavailable =
    disabled ||
    review.pending ||
    review.requiresRefresh ||
    draft.isOutdated ||
    draft.reviewStatus !== 'PENDING_REVIEW';

  return (
    <div
      className="grid min-w-0 gap-2 border-t border-border pt-3 text-sm"
      aria-busy={review.pending}
    >
      <label className="flex items-start gap-2">
        <input
          type="checkbox"
          checked={confirmed}
          disabled={unavailable}
          onChange={(event) => setConfirmed(event.target.checked)}
        />
        <span>
          I checked this saved reply against the claim record and fictional
          policy.
        </span>
      </label>
      <Button
        type="button"
        className="h-8 justify-self-start px-3 text-xs"
        disabled={unavailable || !confirmed}
        onClick={() => {
          if (confirmed) void review.review();
        }}
      >
        {review.pending ? 'Recording review…' : 'Mark as reviewed'}
      </Button>
      {review.errorMessage && <p role="alert">{review.errorMessage}</p>}
      {review.requiresRefresh && (
        <RefreshButton
          label="Refresh before reviewing again"
          onClick={onRefresh}
        />
      )}
    </div>
  );
}

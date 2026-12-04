import { useEffect, useId, useRef, useState } from 'react';
import type { SubmitEvent } from 'react';
import { completeAction } from '@/claims/complete-action';
import { Button } from '@/components/ui/button';

type Props = {
  claimId: string;
  expectedVersion: number;
  accessToken: string;
  onCompleted?: () => void;
};

const failureMessages = {
  invalid:
    'Check your completion details. Enter between 1 and 4,000 characters.',
  unauthenticated: 'Your session could not be verified. Please sign in again.',
  forbidden:
    'Only an administrator or the assigned warehouse staff member can complete this action.',
  not_found:
    'The claim could not be found in your permitted scope. Refresh the claim before trying again.',
  conflict:
    'The claim has changed or the action has already been completed. Refresh the claim before trying again.',
};

export function ActionCompletionForm({
  claimId,
  expectedVersion,
  accessToken,
  onCompleted,
}: Props) {
  const titleId = useId();
  const detailsId = useId();
  const [completionDetails, setCompletionDetails] = useState('');
  const [pending, setPending] = useState(false);
  const [completed, setCompleted] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [requiresRefresh, setRequiresRefresh] = useState(false);
  const inFlight = useRef(false);
  const mounted = useRef(false);
  const disabled = pending || completed || requiresRefresh;

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  async function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmedDetails = completionDetails.trim();
    if (!trimmedDetails || disabled || inFlight.current) return;
    if (trimmedDetails.length > 4000) {
      setErrorMessage(failureMessages.invalid);
      return;
    }
    inFlight.current = true;
    setPending(true);
    setErrorMessage(null);
    let confirmed = false;

    try {
      const result = await completeAction(
        claimId,
        { expectedVersion, completionDetails: trimmedDetails },
        accessToken,
      );
      if (!mounted.current) return;
      if (result.status === 'completed') {
        setCompleted(true);
        confirmed = true;
      } else {
        setErrorMessage(failureMessages[result.status]);
        if (result.status !== 'invalid') setRequiresRefresh(true);
      }
    } catch {
      if (mounted.current) {
        setErrorMessage(
          'Unable to confirm action completion. Refresh the claim before trying again.',
        );
        setRequiresRefresh(true);
      }
    } finally {
      inFlight.current = false;
      if (mounted.current) setPending(false);
    }

    if (confirmed && mounted.current) onCompleted?.();
  }

  return (
    <form
      aria-labelledby={titleId}
      aria-busy={pending}
      onSubmit={handleSubmit}
      className="grid gap-3"
    >
      <h3 id={titleId}>Complete repair or replacement</h3>
      <p>Completing this action resolves the claim.</p>
      {completed && <p role="status">Action completion confirmed.</p>}
      {errorMessage && <p role="alert">{errorMessage}</p>}
      <div className="grid gap-1">
        <label htmlFor={detailsId}>Completion details</label>
        <textarea
          id={detailsId}
          name="completionDetails"
          value={completionDetails}
          onChange={(event) => setCompletionDetails(event.target.value)}
          required
          maxLength={4000}
          rows={6}
          disabled={disabled}
          className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500"
        />
      </div>
      <Button type="submit" disabled={disabled || !completionDetails.trim()}>
        {pending ? 'Completing action…' : 'Complete action'}
      </Button>
    </form>
  );
}

import { useEffect, useId, useRef, useState } from 'react';
import type { SubmitEvent } from 'react';
import { recordDecision } from '@/claims/record-decision';
import type { RecordDecisionInput } from '@/claims/record-decision';
import { Button } from '@/components/ui/button';

type Props = {
  claimId: string;
  expectedVersion: number;
  accessToken: string;
  onRecorded?: () => void;
};

const failureMessages = {
  invalid:
    'Check the outcome and rejection reason. Rejections require between 1 and 2,000 characters.',
  unauthenticated: 'Your session could not be verified. Please sign in again.',
  forbidden: 'Only administrators can record claim decisions.',
  not_found:
    'The claim could not be found. Refresh the claim before trying again.',
  conflict:
    'The claim has changed or a decision has already been recorded. Refresh the claim before trying again.',
};

export function ClaimDecisionForm({
  claimId,
  expectedVersion,
  accessToken,
  onRecorded,
}: Props) {
  const titleId = useId();
  const outcomeId = useId();
  const reasonId = useId();

  //Reusing the input type keeps the state’s allowed values aligned with the request contract.
  const [outcome, setOutcome] =
    useState<RecordDecisionInput['outcome']>('REPAIR');
  const [rejectionReason, setRejectionReason] = useState('');
  const [pending, setPending] = useState(false);
  const [recorded, setRecorded] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [requiresRefresh, setRequiresRefresh] = useState(false);
  const inFlight = useRef(false);
  const mounted = useRef(false);
  const disabled = pending || recorded || requiresRefresh;
  const controlClassName =
    'rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500';

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  async function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (disabled || inFlight.current) return;
    if (outcome === 'REJECTION' && !rejectionReason.trim()) return;
    if (outcome === 'REJECTION' && rejectionReason.trim().length > 2000) {
      setErrorMessage(failureMessages.invalid);
      return;
    }
    const input: RecordDecisionInput =
      outcome === 'REJECTION'
        ? { expectedVersion, outcome, rejectionReason: rejectionReason.trim() }
        : { expectedVersion, outcome };
    inFlight.current = true;
    setPending(true);
    setErrorMessage(null);
    let confirmed = false;

    try {
      const result = await recordDecision(claimId, input, accessToken);
      if (!mounted.current) return;
      if (result.status === 'recorded') {
        setRecorded(true);
        confirmed = true;
      } else {
        setErrorMessage(failureMessages[result.status]);
        if (result.status !== 'invalid') setRequiresRefresh(true);
      }
    } catch {
      if (mounted.current) {
        setErrorMessage(
          'Unable to confirm decision recording. Refresh the claim before trying again.',
        );
        setRequiresRefresh(true);
      }
    } finally {
      inFlight.current = false;
      if (mounted.current) setPending(false);
    }
    if (confirmed && mounted.current) onRecorded?.();
  }

  return (
    <form
      aria-labelledby={titleId}
      aria-busy={pending}
      onSubmit={handleSubmit}
      className="grid gap-3"
    >
      <h3 id={titleId}>Record claim decision</h3>
      <p>This records the final decision for this claim.</p>
      {recorded && <p role="status">Decision recorded.</p>}
      {errorMessage && <p role="alert">{errorMessage}</p>}
      <div className="grid gap-1">
        <label htmlFor={outcomeId}>Outcome</label>
        <select
          id={outcomeId}
          name="outcome"
          value={outcome}
          disabled={disabled}
          required
          className={controlClassName}
          onChange={(event) => {
            const value = event.target.value;
            if (
              value === 'REPAIR' ||
              value === 'REPLACEMENT' ||
              value === 'REJECTION'
            )
              setOutcome(value);
          }}
        >
          <option value="REPAIR">Repair</option>
          <option value="REPLACEMENT">Replacement</option>
          <option value="REJECTION">Rejection</option>
        </select>
      </div>
      {outcome === 'REJECTION' ? (
        <>
          <p>Rejection resolves this claim immediately.</p>
          <div className="grid gap-1">
            <label htmlFor={reasonId}>Rejection reason</label>
            <textarea
              id={reasonId}
              name="rejectionReason"
              value={rejectionReason}
              onChange={(event) => setRejectionReason(event.target.value)}
              required
              maxLength={2000}
              rows={4}
              disabled={disabled}
              className={controlClassName}
            />
          </div>
        </>
      ) : (
        <p>
          Repair or replacement work must be completed before the claim can be
          resolved.
        </p>
      )}
      <Button
        type="submit"
        disabled={
          disabled || (outcome === 'REJECTION' && !rejectionReason.trim())
        }
      >
        {pending ? 'Recording decision…' : 'Record decision'}
      </Button>
    </form>
  );
}

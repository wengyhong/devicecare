import { useEffect, useRef, useState } from 'react';
import { beginAssessment } from '@/claims/begin-assessment';
import { Button } from '@/components/ui/button';

type Props = {
  claimId: string;
  expectedVersion: number;
  accessToken: string;
  onStarted?: () => void;
};

const failureMessages = {
  invalid:
    'The assessment request is invalid. Refresh the claim before trying again.',
  unauthenticated: 'Your session could not be verified. Please sign in again.',
  forbidden: 'Only the assigned warehouse staff member can begin assessment.',
  not_found:
    'The claim could not be found in your assigned work. Refresh the claim before trying again.',
  conflict:
    'The claim has changed or assessment has already begun. Refresh the claim before trying again.',
};

export function BeginAssessmentButton({
  claimId,
  expectedVersion,
  accessToken,
  onStarted,
}: Props) {
  const [pending, setPending] = useState(false);
  const [started, setStarted] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [requiresRefresh, setRequiresRefresh] = useState(false);
  const inFlight = useRef(false);
  const mounted = useRef(false);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  async function handleClick() {
    if (inFlight.current || started || requiresRefresh) return;
    inFlight.current = true;
    setPending(true);
    setErrorMessage(null);
    let confirmed = false;
    try {
      const result = await beginAssessment(
        claimId,
        { expectedVersion },
        accessToken,
      );
      if (!mounted.current) return;
      if (result.status === 'started') {
        setStarted(true);
        confirmed = true;
      } else {
        setErrorMessage(failureMessages[result.status]);
        setRequiresRefresh(true);
      }
    } catch {
      if (mounted.current) {
        setErrorMessage(
          'Unable to confirm assessment start. Refresh the claim before trying again.',
        );
        setRequiresRefresh(true);
      }
    } finally {
      inFlight.current = false;
      if (mounted.current) setPending(false);
    }
    if (confirmed && mounted.current) onStarted?.();
  }

  return (
    <div className="grid gap-3" aria-busy={pending}>
      {errorMessage && <p role="alert">{errorMessage}</p>}
      {started && <p role="status">Assessment started.</p>}
      <Button
        type="button"
        onClick={() => {
          void handleClick();
        }}
        disabled={pending || started || requiresRefresh}
      >
        {pending ? 'Starting assessment…' : 'Begin assessment'}
      </Button>
    </div>
  );
}

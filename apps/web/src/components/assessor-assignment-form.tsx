import { useId, useState } from 'react';
import type { SubmitEvent } from 'react';
import { assignAssessor } from '@/claims/assign-assessor';
import { Button } from '@/components/ui/button';
import { AssessorSelect } from './assessor-select';

type Props = {
  claimId: string;
  expectedVersion: number;
  accessToken: string;
  onAssigned?: () => void;
};

export function AssessorAssignmentForm({
  claimId,
  expectedVersion,
  accessToken,
  onAssigned,
}: Props) {
  const titleId = useId();
  const [assessorId, setAssessorId] = useState('');
  const [pending, setPending] = useState(false);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [requiresRefresh, setRequiresRefresh] = useState(false);
  const disabled = pending || successMessage !== null || requiresRefresh;

  async function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!assessorId || disabled) return;
    setPending(true);
    setErrorMessage(null);
    let confirmed = false;

    try {
      const result = await assignAssessor(
        claimId,
        { assessorId, expectedVersion },
        accessToken,
      );
      switch (result.status) {
        case 'assigned':
          setSuccessMessage('Assessor assignment confirmed.');
          confirmed = true;
          break;
        case 'invalid':
          setErrorMessage('Check your assessor selection and try again.');
          break;
        case 'unauthenticated':
          setErrorMessage(
            'Your session could not be verified. Please sign in again.',
          );
          break;
        case 'forbidden':
          setErrorMessage('Only administrators can assign assessors.');
          break;
        case 'not_found':
          setErrorMessage(
            'The claim or eligible assessor could not be found. Refresh the claim before trying again.',
          );
          setRequiresRefresh(true);
          break;
        case 'conflict':
          setErrorMessage(
            'The claim can no longer be assigned using this version or status. Refresh the claim before trying again.',
          );
          setRequiresRefresh(true);
          break;
      }
    } catch {
      setErrorMessage(
        'Unable to confirm assessor assignment. Refresh the claim before trying again.',
      );
      setRequiresRefresh(true);
    } finally {
      setPending(false);
    }

    // A parent UI callback failure must not be reported as a failed API write.
    if (confirmed) onAssigned?.();
  }

  return (
    <form
      aria-labelledby={titleId}
      aria-busy={pending}
      onSubmit={handleSubmit}
      className="grid gap-3"
    >
      <h3 id={titleId}>Assign warehouse assessor</h3>
      {successMessage && <p role="status">{successMessage}</p>}
      {errorMessage && <p role="alert">{errorMessage}</p>}
      <AssessorSelect
        accessToken={accessToken}
        value={assessorId}
        onChange={setAssessorId}
        disabled={disabled}
      />
      <Button type="submit" disabled={disabled || !assessorId}>
        {pending ? 'Assigning assessor…' : 'Assign assessor'}
      </Button>
    </form>
  );
}

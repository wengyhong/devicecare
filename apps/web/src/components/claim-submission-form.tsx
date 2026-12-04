import { useState } from 'react';
import type { SubmitEvent } from 'react';
import { Button } from '@/components/ui/button';
import { createClaim } from '@/claims/create-claim';
import type { CreateClaimInput } from '@/claims/create-claim';
import type { CreatedClaim } from '@/claims/created-claim';

type Props = {
  purchaseRecordId: string;
  accessToken: string;
  onCreated?: () => void;
};

export function ClaimSubmissionForm({
  purchaseRecordId,
  accessToken,
  onCreated,
}: Props) {
  const [type, setType] = useState<CreateClaimInput['type']>('WARRANTY');
  const [description, setDescription] = useState('');
  const [pending, setPending] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [createdClaim, setCreatedClaim] = useState<CreatedClaim | null>(null);
  const disabled = pending || createdClaim !== null;

  async function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending || createdClaim) return;

    setErrorMessage(null);
    setPending(true);
    try {
      const result = await createClaim(
        { purchaseRecordId, type, description },
        accessToken,
      );
      switch (result.status) {
        case 'created':
          setCreatedClaim(result.claim);
          onCreated?.();
          break;
        case 'invalid':
          setErrorMessage(
            'Check the claim type and description and try again.',
          );
          break;
        case 'unauthenticated':
          setErrorMessage(
            'Your session could not be verified. Please sign out and sign in again.',
          );
          break;
        case 'forbidden':
          setErrorMessage(
            'You do not have permission to submit claims for this purchase.',
          );
          break;
        case 'purchase_not_found':
          setErrorMessage(
            'The purchase could not be found in your permitted stores. Look up the device again.',
          );
          break;
        case 'ineligible':
          setErrorMessage(
            'This purchase is not eligible for the selected claim type under the fictional sample policy.',
          );
          break;
      }
    } catch {
      setErrorMessage(
        'Unable to confirm claim submission. Check whether it was saved before trying again.',
      );
    } finally {
      setPending(false);
    }
  }
  const controlClassName =
    'rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500';

  return (
    <form
      aria-labelledby="claim-submission-title"
      aria-busy={pending}
      className="grid gap-4"
      onSubmit={handleSubmit}
    >
      <h2 id="claim-submission-title">Submit claim</h2>
      {errorMessage && <p role="alert">{errorMessage}</p>}
      {createdClaim && (
        <p role="status">
          Claim {createdClaim.id} submitted successfully. Status: Submitted.
        </p>
      )}
      <div className="grid gap-1">
        <label htmlFor="claim-type">Claim type</label>
        <select
          id="claim-type"
          name="type"
          required
          disabled={disabled}
          className={controlClassName}
          value={type}
          onChange={(event) => {
            const value = event.target.value;
            if (value === 'RETURN' || value === 'WARRANTY') {
              setType(value);
            }
          }}
        >
          <option value="RETURN">Return</option>
          <option value="WARRANTY">Warranty</option>
        </select>
      </div>
      <div className="grid gap-1">
        <label htmlFor="claim-description">Description</label>
        <textarea
          id="claim-description"
          name="description"
          required
          disabled={disabled}
          maxLength={2000}
          rows={4}
          className={controlClassName}
          value={description}
          onChange={(event) => setDescription(event.target.value)}
        />
      </div>
      <Button type="submit" disabled={disabled}>
        {pending ? 'Submitting…' : 'Submit claim'}
      </Button>
    </form>
  );
}

import { useId, useState } from 'react';
import type { ReactNode } from 'react';
import { useAssignableAssessors } from '@/hooks/use-assignable-assessors';
import { Button } from '@/components/ui/button';

type AssessorSelectProps = {
  accessToken: string;
  value: string;
  onChange: (assessorId: string) => void;
  disabled?: boolean;
};

export function AssessorSelect({
  accessToken,
  value,
  onChange,
  disabled = false,
}: AssessorSelectProps) {
  const [refreshKey, setRefreshKey] = useState(0);
  const selectId = useId();
  const result = useAssignableAssessors(accessToken, refreshKey);
  let content: ReactNode;

  switch (result.status) {
    case 'signed_out':
    case 'unauthenticated':
      content = <p role="alert">Sign in to load assessors.</p>;
      break;
    case 'checking':
      content = <p role="status">Loading assessors...</p>;
      break;
    case 'forbidden':
      content = <p role="alert">Only administrators can assign assessors.</p>;
      break;
    case 'error':
      content = (
        <>
          <p role="alert">{result.message}</p>
          <Button
            type="button"
            variant="outline"
            disabled={disabled}
            onClick={() => setRefreshKey((current) => current + 1)}
          >
            Retry
          </Button>
        </>
      );
      break;
    case 'ready':
      content =
        result.data.length === 0 ? (
          <p role="status">No active warehouse assessors are available.</p>
        ) : (
          <>
            <label htmlFor={selectId}>Warehouse assessor</label>
            <select
              id={selectId}
              value={value}
              onChange={(event) => onChange(event.target.value)}
              disabled={disabled}
              required
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500"
            >
              <option value="">Select an assessor</option>
              {result.data.map((assessor) => (
                <option key={assessor.id} value={assessor.id}>
                  {assessor.displayName}
                </option>
              ))}
            </select>
          </>
        );
      break;
  }

  return <div className="grid gap-1">{content}</div>;
}

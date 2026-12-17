import type { ClaimSummary } from '@/claims/claim-list';
import { claimStatusPresentation } from '@/claims/claim-status-presentation';
import { cn } from '@/lib/utils';

export function ClaimStatusBadge({
  status,
  className,
}: {
  status: ClaimSummary['status'];
  className?: string;
}) {
  const presentation = claimStatusPresentation[status];
  return (
    <span
      className={cn(
        'inline-flex max-w-full items-center rounded-full border px-2.5 py-1 text-xs font-medium whitespace-nowrap',
        presentation.className,
        className,
      )}
    >
      {presentation.label}
    </span>
  );
}

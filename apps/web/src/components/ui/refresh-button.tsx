import { RefreshCw } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Button } from './button';

type Props = {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  loading?: boolean;
  className?: string;
};

export function RefreshButton({
  label,
  onClick,
  disabled = false,
  loading = false,
  className,
}: Props) {
  return (
    <Button
      type="button"
      variant="outline"
      aria-label={label}
      title={label}
      aria-busy={loading}
      disabled={disabled || loading}
      onClick={onClick}
      className={cn('h-10 w-10 shrink-0 p-0', className)}
    >
      <RefreshCw
        aria-hidden="true"
        size={18}
        className={loading ? 'motion-safe:animate-spin' : undefined}
      />
    </Button>
  );
}

import { useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { Button } from './ui/button';

export function CopyReplyButton({
  body,
  disabled,
}: {
  body: string;
  disabled: boolean;
}) {
  const [status, setStatus] = useState<'idle' | 'copying' | 'copied' | 'error'>(
    'idle',
  );

  async function copyReply() {
    setStatus('copying');
    try {
      await navigator.clipboard.writeText(body);
      setStatus('copied');
    } catch {
      setStatus('error');
    }
  }

  return (
    <div className="grid gap-1">
      <Button
        type="button"
        variant="outline"
        className="h-8 justify-self-start px-3 text-xs"
        disabled={disabled || status === 'copying'}
        onClick={() => void copyReply()}
      >
        {status === 'copied' ? (
          <Check aria-hidden="true" size={14} />
        ) : (
          <Copy aria-hidden="true" size={14} />
        )}
        {status === 'copied' ? 'Copied' : 'Copy reply'}
      </Button>
      {status === 'error' && (
        <p role="alert" className="text-xs">
          Unable to copy. Select the reply text and copy it manually.
        </p>
      )}
    </div>
  );
}

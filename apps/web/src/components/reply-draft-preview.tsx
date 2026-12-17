import { useId, useState } from 'react';
import { cn } from '@/lib/utils';

export function ReplyDraftPreview({ body }: { body: string }) {
  const [expanded, setExpanded] = useState(false);
  const bodyId = useId();
  const longReply = body.length > 240 || body.split('\n').length > 4;
  return (
    <div className="grid min-w-0 gap-1">
      <p
        id={bodyId}
        className={cn(
          'break-words whitespace-pre-wrap text-sm leading-relaxed',
          longReply && !expanded && 'line-clamp-3',
        )}
      >
        {body}
      </p>
      {longReply && (
        <button
          type="button"
          className="justify-self-start py-1 text-xs font-medium text-primary underline underline-offset-4"
          aria-expanded={expanded}
          aria-controls={bodyId}
          onClick={() => setExpanded((current) => !current)}
        >
          {expanded ? 'Show less' : 'Read full draft'}
        </button>
      )}
    </div>
  );
}

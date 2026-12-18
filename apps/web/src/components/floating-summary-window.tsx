import { useEffect, useId, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { GripVertical, X } from 'lucide-react';
import { Button } from './ui/button';

type Position = { x: number; y: number };

export function FloatingSummaryWindow({
  children,
  onClose,
  initialTop = 96,
}: {
  children: ReactNode;
  onClose: () => void;
  initialTop?: number;
}) {
  const titleId = useId();
  const helpId = useId();
  const windowRef = useRef<HTMLDivElement>(null);
  const handle = useRef<HTMLButtonElement>(null);
  const drag = useRef<{
    pointerId: number;
    x: number;
    y: number;
    start: Position;
  } | null>(null);
  const [position, setPosition] = useState<Position>(() => ({
    x: Math.max(12, window.innerWidth - 440),
    y: initialTop,
  }));

  function move(next: Position) {
    const bounds = windowRef.current?.getBoundingClientRect();
    if (!bounds) return;
    const x = Math.max(
      12,
      Math.min(next.x, window.innerWidth - bounds.width - 12),
    );
    const y = Math.max(
      12,
      Math.min(next.y, window.innerHeight - bounds.height - 12),
    );
    setPosition((current) =>
      current.x === x && current.y === y ? current : { x, y },
    );
  }

  useEffect(() => {
    const element = windowRef.current;
    if (!element) return;
    handle.current?.focus({ preventScroll: true });
    const keepVisible = () => {
      const bounds = element.getBoundingClientRect();
      const x = Math.max(
        12,
        Math.min(bounds.x, window.innerWidth - bounds.width - 12),
      );
      const y = Math.max(
        12,
        Math.min(bounds.y, window.innerHeight - bounds.height - 12),
      );
      setPosition((current) =>
        current.x === x && current.y === y ? current : { x, y },
      );
    };
    const observer = new ResizeObserver(keepVisible);
    observer.observe(element);
    window.addEventListener('resize', keepVisible);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', keepVisible);
    };
  }, []);

  return createPortal(
    <div
      ref={windowRef}
      role="dialog"
      aria-modal="false"
      aria-labelledby={titleId}
      className="fixed z-40 flex max-h-[calc(100dvh-1.5rem)] w-[min(26rem,calc(100vw-1.5rem))] flex-col overflow-hidden rounded-xl border border-border-strong bg-surface shadow-2xl"
      style={{ left: position.x, top: position.y }}
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.stopPropagation();
          onClose();
        }
      }}
    >
      <div className="flex shrink-0 items-center gap-2 border-b border-border bg-surface-subtle p-2">
        <button
          ref={handle}
          type="button"
          aria-label="Move summary window"
          aria-describedby={helpId}
          className="flex min-w-0 flex-1 touch-none cursor-move select-none items-center gap-2 rounded-md p-2 text-left font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
          onPointerDown={(event) => {
            if (event.button !== 0 || !event.isPrimary) return;
            const bounds = windowRef.current!.getBoundingClientRect();
            drag.current = {
              pointerId: event.pointerId,
              x: event.clientX,
              y: event.clientY,
              start: { x: bounds.x, y: bounds.y },
            };
            event.currentTarget.setPointerCapture(event.pointerId);
          }}
          onPointerMove={(event) => {
            const current = drag.current;
            if (!current || current.pointerId !== event.pointerId) return;
            move({
              x: current.start.x + event.clientX - current.x,
              y: current.start.y + event.clientY - current.y,
            });
          }}
          onPointerUp={(event) => {
            if (drag.current?.pointerId !== event.pointerId) return;
            drag.current = null;
            event.currentTarget.releasePointerCapture(event.pointerId);
          }}
          onPointerCancel={() => {
            drag.current = null;
          }}
          onLostPointerCapture={() => {
            drag.current = null;
          }}
          onKeyDown={(event) => {
            if (event.altKey || event.ctrlKey || event.metaKey) return;
            const step = event.shiftKey ? 40 : 20;
            const offsets: Record<string, Position> = {
              ArrowLeft: { x: -step, y: 0 },
              ArrowRight: { x: step, y: 0 },
              ArrowUp: { x: 0, y: -step },
              ArrowDown: { x: 0, y: step },
            };
            if (event.key === 'Home') {
              event.preventDefault();
              move({ x: window.innerWidth - 440, y: 96 });
            } else if (offsets[event.key]) {
              event.preventDefault();
              move({
                x: position.x + offsets[event.key].x,
                y: position.y + offsets[event.key].y,
              });
            }
          }}
        >
          <GripVertical aria-hidden="true" size={18} className="shrink-0" />
          <span id={titleId}>Claim summary</span>
        </button>
        <Button
          type="button"
          variant="outline"
          aria-label="Close summary window"
          title="Close summary window"
          className="h-9 w-9 shrink-0 p-0"
          onClick={onClose}
        >
          <X aria-hidden="true" size={18} />
        </Button>
      </div>
      <p id={helpId} className="sr-only">
        Drag this title bar, or use arrow keys to move the window. Home resets
        its position. Escape closes it. The rest of the page remains available.
      </p>
      <div className="grid min-h-0 gap-3 overflow-y-auto p-4 text-sm">
        {children}
      </div>
    </div>,
    document.body,
  );
}

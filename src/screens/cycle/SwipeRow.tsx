import { useRef, useState, type ReactNode } from 'react';
import { swipeCommits, swipeIntent, swipeOffset, type SwipeIntent } from './swipe';

/**
 * Wraps a row so it can be swiped left to mark it. Touch scrolling stays vertical (`touch-action: pan-y`).
 * The tap path (the row button inside) always works too, for keyboards, screen readers and mice.
 */
export function SwipeRow({
  enabled,
  actionLabel,
  onCommit,
  children,
}: {
  enabled: boolean;
  actionLabel: string;
  onCommit: () => void;
  children: ReactNode;
}) {
  const [offset, setOffset] = useState(0);
  const start = useRef<{ x: number; y: number; id: number } | null>(null);
  const intent = useRef<SwipeIntent>('undecided');
  const swiped = useRef(false);

  function reset() {
    start.current = null;
    intent.current = 'undecided';
    setOffset(0);
  }

  if (!enabled) return <>{children}</>;

  return (
    <div className={offset < 0 ? "swipe is-dragging" : "swipe"}>
      <div className="swipe-action" aria-hidden="true">
        {actionLabel}
      </div>
      <div
        className="swipe-face"
        style={{ transform: offset === 0 ? undefined : `translateX(${offset}px)`, transition: start.current ? 'none' : undefined }}
        onPointerDown={(event) => {
          if (event.button !== 0) return;
          swiped.current = false;
          start.current = { x: event.clientX, y: event.clientY, id: event.pointerId };
          intent.current = 'undecided';
        }}
        onPointerMove={(event) => {
          const from = start.current;
          if (!from || from.id !== event.pointerId || intent.current === 'scroll') return;
          const dx = event.clientX - from.x;
          const dy = event.clientY - from.y;
          if (intent.current === 'undecided') {
            intent.current = swipeIntent(dx, dy);
            if (intent.current === 'swipe') event.currentTarget.setPointerCapture(event.pointerId);
          }
          if (intent.current === 'swipe') setOffset(swipeOffset(dx));
        }}
        onPointerUp={(event) => {
          const from = start.current;
          if (!from || from.id !== event.pointerId) return;
          const committed = intent.current === 'swipe' && swipeCommits(event.clientX - from.x);
          swiped.current = intent.current === 'swipe';
          reset();
          if (committed) onCommit();
        }}
        onPointerCancel={reset}
        onClickCapture={(event) => {
          // A drag ends in a click on some browsers; that is not a tap.
          if (swiped.current) {
            event.stopPropagation();
            event.preventDefault();
            swiped.current = false;
          }
        }}
      >
        {children}
      </div>
    </div>
  );
}

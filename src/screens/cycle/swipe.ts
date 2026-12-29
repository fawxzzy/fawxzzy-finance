// Swipe-to-mark geometry, kept pure so it can be tested without a browser.
/** A left swipe past this many pixels commits the mark. */
export const SWIPE_COMMIT_PX = 88;
/** How far the row can be dragged. */
export const SWIPE_MAX_PX = 140;
/** Movement before we decide between a scroll and a swipe. */
export const SWIPE_DECIDE_PX = 8;

export type SwipeIntent = 'undecided' | 'swipe' | 'scroll';

export function swipeIntent(dx: number, dy: number): SwipeIntent {
  const ax = Math.abs(dx);
  const ay = Math.abs(dy);
  if (ax < SWIPE_DECIDE_PX && ay < SWIPE_DECIDE_PX) return 'undecided';
  return ax > ay * 1.5 && dx < 0 ? 'swipe' : 'scroll';
}

/** Row offset while dragging: only leftwards, with a stop. */
export function swipeOffset(dx: number): number {
  return Math.max(-SWIPE_MAX_PX, Math.min(0, dx));
}

export function swipeCommits(dx: number): boolean {
  return dx <= -SWIPE_COMMIT_PX;
}

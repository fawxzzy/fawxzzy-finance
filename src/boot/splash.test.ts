import { afterEach, describe, expect, it, vi } from 'vitest';
import { SPLASH_ID, dismissAfterFirstPaint, dismissBootSplash } from './splash';

function page() {
  document.body.innerHTML = `<div id="root"></div><div id="${SPLASH_ID}"></div>`;
  return document.getElementById(SPLASH_ID) as HTMLElement;
}
afterEach(() => {
  vi.useRealTimers();
  document.body.innerHTML = '';
});

describe('dismissBootSplash', () => {
  it('removes the splash at once when motion is reduced', () => {
    page();
    dismissBootSplash(document, true);
    expect(document.getElementById(SPLASH_ID)).toBeNull();
  });

  it('fades first, then removes, so there is no flicker', () => {
    vi.useFakeTimers();
    const splash = page();
    dismissBootSplash(document, false);
    expect(splash.classList.contains('is-done')).toBe(true);
    expect(document.getElementById(SPLASH_ID)).not.toBeNull();
    vi.advanceTimersByTime(300);
    expect(document.getElementById(SPLASH_ID)).toBeNull();
  });

  it('is a no-op when there is no splash (second call, test mode, other pages)', () => {
    document.body.innerHTML = '<div id="root"></div>';
    expect(() => dismissBootSplash(document, false)).not.toThrow();
  });
});

describe('dismissAfterFirstPaint', () => {
  it('waits two animation frames before it starts to fade', () => {
    vi.useFakeTimers();
    const frames: FrameRequestCallback[] = [];
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => frames.push(cb));
    const splash = page();
    dismissAfterFirstPaint(document);
    expect(splash.classList.contains('is-done')).toBe(false);
    frames.shift()?.(0);
    expect(splash.classList.contains('is-done')).toBe(false);
    frames.shift()?.(0);
    expect(splash.classList.contains('is-done') || document.getElementById(SPLASH_ID) === null).toBe(true);
    vi.restoreAllMocks();
  });
});

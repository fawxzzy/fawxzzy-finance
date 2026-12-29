/** The pre-JS splash is the #boot-splash block in index.html. The app removes it once its first screen is on the page. */
export const SPLASH_ID = 'boot-splash';
const FADE_MS = 200;

export function dismissBootSplash(doc: Document = document, reducedMotion?: boolean): void {
  const splash = doc.getElementById(SPLASH_ID);
  if (!splash) return;
  const still = reducedMotion ?? doc.defaultView?.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
  if (still) {
    splash.remove();
    return;
  }
  splash.classList.add('is-done'); // opacity transition in index.html
  const win = doc.defaultView;
  if (win) win.setTimeout(() => splash.remove(), FADE_MS + 40);
  else splash.remove();
}

/** Run after render(): two animation frames so the first React paint is on screen before the splash starts to fade. */
export function dismissAfterFirstPaint(doc: Document = document): void {
  const win = doc.defaultView;
  if (!win?.requestAnimationFrame) return dismissBootSplash(doc);
  win.requestAnimationFrame(() => win.requestAnimationFrame(() => dismissBootSplash(doc)));
}

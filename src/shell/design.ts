// Visual design preview switch (i38). `?design=<name>` picks one of the app-kit designs (DESIGN_NAMES) for this tab
// session (sessionStorage); `?design=default` (or any name that is not a design) goes back to the current look.
// Preview builds may set VITE_DESIGN_DEFAULT=<name> (i42: vault) so the look shows with no param; `?design=default`
// then stores a "default" sentinel so the current look stays one tap away for comparison.
// Dev and test builds only: main.tsx calls initDesign behind a build-time condition, so a production build drops this
// module and every design stylesheet, and without `?design=` nothing changes (no attribute, no extra CSS).
// A design is the kit theme file (tokens) plus this app's overlay in src/styles/designs/<name>.css (app-only rules).
import { applyDesign, isDesignName, type DesignName } from '@fawxzzy/app-kit/theme';

export const DESIGN_STORAGE_KEY = 'fin.design';
export const DESIGN_PARAM = 'design';

export type DesignLoader = () => Promise<unknown>;

/** One static loader per design so the bundler makes one CSS chunk each, fetched only when that design is picked. */
export const DESIGN_LOADERS: Record<DesignName, DesignLoader> = {
  vault: () => Promise.all([import('@fawxzzy/app-kit/themes/vault.css'), import('../styles/designs/vault.css')]),
};

const DEFAULT_SENTINEL = 'default';

/** The preview build's default design (VITE_DESIGN_DEFAULT), or null when unset or not a kit design. */
export function previewDefault(raw: unknown = import.meta.env.VITE_DESIGN_DEFAULT): DesignName | null {
  return typeof raw === 'string' && isDesignName(raw) ? raw : null;
}

export interface DesignStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

/** The design for this visit: the URL wins (and is remembered for the session), else the session's last pick, else
 *  the preview build's default (`fallback`). With a fallback, `?design=default` is remembered as a sentinel. */
export function resolveDesign(search: string, store: DesignStore | null, fallback: DesignName | null = previewDefault()): DesignName | null {
  const asked = new URLSearchParams(search).get(DESIGN_PARAM);
  if (asked !== null) {
    const picked = isDesignName(asked) ? asked : null;
    try {
      if (picked !== null) store?.setItem(DESIGN_STORAGE_KEY, picked);
      else if (fallback !== null) store?.setItem(DESIGN_STORAGE_KEY, DEFAULT_SENTINEL);
      else store?.removeItem(DESIGN_STORAGE_KEY);
    } catch {
      // Storage can be blocked (private mode); the URL still decides this page.
    }
    return picked;
  }
  let kept: string | null = null;
  try {
    kept = store?.getItem(DESIGN_STORAGE_KEY) ?? null;
  } catch {
    kept = null;
  }
  if (kept === DEFAULT_SENTINEL) return null;
  return kept !== null && isDesignName(kept) ? kept : fallback;
}

export interface InitDesignOptions {
  search?: string;
  store?: DesignStore | null;
  root?: { setAttribute(name: string, value: string): void; removeAttribute(name: string): void };
  loaders?: Record<DesignName, DesignLoader>;
  /** Defaults to the preview build's VITE_DESIGN_DEFAULT. */
  fallback?: DesignName | null;
}

/** Loads the picked design's CSS, then sets data-fx-design on <html>. Resolves to the design applied (null = none). */
export async function initDesign(options: InitDesignOptions = {}): Promise<DesignName | null> {
  const name = resolveDesign(options.search ?? window.location.search, options.store === undefined ? safeSessionStorage() : options.store, options.fallback === undefined ? previewDefault() : options.fallback);
  if (name === null) return null;
  await (options.loaders ?? DESIGN_LOADERS)[name]();
  return applyDesign(name, { root: options.root ?? document.documentElement });
}

function safeSessionStorage(): DesignStore | null {
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

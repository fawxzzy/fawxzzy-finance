// Visual design preview switch (i38). `?design=<name>` picks one of the app-kit designs (DESIGN_NAMES) for this tab
// session (sessionStorage); `?design=default` (or any name that is not a design) goes back to the current look.
// Dev and test builds only: main.tsx calls initDesign behind a build-time condition, so a production build drops this
// module and every design stylesheet, and without `?design=` nothing changes (no attribute, no extra CSS).
// A design is the kit theme file (tokens) plus this app's overlay in src/styles/designs/<name>.css (app-only rules).
import { applyDesign, isDesignName, type DesignName } from '@fawxzzy/app-kit/theme';

export const DESIGN_STORAGE_KEY = 'fin.design';
export const DESIGN_PARAM = 'design';

export type DesignLoader = () => Promise<unknown>;

/** One static loader per design so the bundler makes one CSS chunk each, fetched only when that design is picked. */
export const DESIGN_LOADERS: Record<DesignName, DesignLoader> = {
  ledger: () => Promise.all([import('@fawxzzy/app-kit/themes/ledger.css'), import('../styles/designs/ledger.css')]),
  vault: () => Promise.all([import('@fawxzzy/app-kit/themes/vault.css'), import('../styles/designs/vault.css')]),
  paper: () => Promise.all([import('@fawxzzy/app-kit/themes/paper.css'), import('../styles/designs/paper.css')]),
  mono: () => Promise.all([import('@fawxzzy/app-kit/themes/mono.css'), import('../styles/designs/mono.css')]),
  bold: () => Promise.all([import('@fawxzzy/app-kit/themes/bold.css'), import('../styles/designs/bold.css')]),
};

export interface DesignStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

/** The design for this visit: the URL wins (and is remembered for the session), else the session's last pick. */
export function resolveDesign(search: string, store: DesignStore | null): DesignName | null {
  const asked = new URLSearchParams(search).get(DESIGN_PARAM);
  if (asked !== null) {
    try {
      if (isDesignName(asked)) store?.setItem(DESIGN_STORAGE_KEY, asked);
      else store?.removeItem(DESIGN_STORAGE_KEY);
    } catch {
      // Storage can be blocked (private mode); the URL still decides this page.
    }
    return isDesignName(asked) ? asked : null;
  }
  let kept: string | null = null;
  try {
    kept = store?.getItem(DESIGN_STORAGE_KEY) ?? null;
  } catch {
    kept = null;
  }
  return kept !== null && isDesignName(kept) ? kept : null;
}

export interface InitDesignOptions {
  search?: string;
  store?: DesignStore | null;
  root?: { setAttribute(name: string, value: string): void; removeAttribute(name: string): void };
  loaders?: Record<DesignName, DesignLoader>;
}

/** Loads the picked design's CSS, then sets data-fx-design on <html>. Resolves to the design applied (null = none). */
export async function initDesign(options: InitDesignOptions = {}): Promise<DesignName | null> {
  const name = resolveDesign(options.search ?? window.location.search, options.store === undefined ? safeSessionStorage() : options.store);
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

// Main navigation variant and the back pattern for child screens.
// Two variants share every screen: the header drop-down menu (`menu`, the app-kit `createAppMenu`, same pattern as
// Mazer's header menu) and the bottom tab bar (`tabs`, the current look). `?nav=tabs` / `?nav=menu` picks one per
// visit (keepSearch carries it between screens); otherwise the build flag VITE_NAV decides, default `menu`.
import type { AppRoute } from './routes';

export type NavVariant = 'menu' | 'tabs';

export function navVariant(search: string = window.location.search, buildDefault: string | undefined = import.meta.env.VITE_NAV): NavVariant {
  const asked = new URLSearchParams(search).get('nav');
  if (asked === 'tabs' || asked === 'menu') return asked;
  return buildDefault === 'tabs' ? 'tabs' : 'menu';
}

export interface BackTarget {
  to: string;
  label: string;
}

/** A child screen (its path is not its own section) goes back to its section: Edit and Add to Bills, Accounts and
 * Set-asides to Settings, Everyday spending to Cycle. Section screens have no back button. */
export function backTarget(route: AppRoute | null, sections: ReadonlyArray<{ path: string; label: string }>): BackTarget | null {
  if (!route || route.path === route.tab) return null;
  const section = sections.find((item) => item.path === route.tab);
  return section ? { to: section.path, label: section.label } : null;
}

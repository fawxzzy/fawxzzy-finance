// The ONE Finance install config, plus the small route helpers that read it. Everything that makes the install
// screen Finance (and not Fitness or Mazer) is a value in FINANCE_INSTALL_CONFIG: name, origin, logo, theme, legal
// links. The resolver, the copy and the step lists are the shared Fitness ones (see resolveScreenKind.ts, copy.ts)
// and carry no Finance wording of their own beyond `appName`.
import { APP_LOGO_SRC, APP_LOGO_SRCSET } from '../ui/appLogo';

export interface InstallTheme {
  /** Page background behind the glow. Matches the icon tile's own fill (docs/BRAND.md). */
  base: string;
  /** Lime (from icon v2's ring): the ring colour, step numbers, glow and the dock button. RGB triplet. */
  accent: string;
  /** Body text. RGB triplet. */
  text: string;
  /** Text on the lime dock button (near-black: 14.2:1 on lime). */
  onAccent: string;
  /** Gold coin. Defined with the rest of the brand but unused here: gold is reserved for headline money figures. */
  gold: string;
}

export interface InstallConfig {
  /** The name inside the copy: "Install Finance", "Finance is installed". */
  appName: string;
  /** The small caps line above the title. */
  kicker: string;
  /** Canonical origin; the "Copy link" button copies `<origin>/install`. */
  origin: string;
  /** The app icon, from the branding files in public/ (precached, so it also shows offline). */
  logoPath: string;
  /** Larger renditions of the same icon for dense screens, so a 76-96 css px icon is never upscaled at dpr 3. Every
   *  URL in it must be precached, or the logo goes blank offline on that dpr (failure 18). */
  logoSrcSet?: string;
  legalLinks: { privacy: string; terms: string };
  theme: InstallTheme;
}

export const FINANCE_INSTALL_CONFIG: InstallConfig = {
  appName: 'Finance',
  kicker: 'Fawxzzy Finance',
  origin: 'https://finance.fawxzzy.com',
  logoPath: APP_LOGO_SRC,
  logoSrcSet: APP_LOGO_SRCSET,
  // Finance has no legal pages of its own; the account host serves the platform documents.
  legalLinks: { privacy: 'https://account.fawxzzy.com/privacy', terms: 'https://account.fawxzzy.com/terms' },
  theme: {
    base: '#101010',
    accent: '179 237 55',
    text: '241 245 242',
    onAccent: '#0a0a0c',
    gold: '#c9900c',
  },
};

export const INSTALL_ROUTE = '/install';
export const INSTALL_BYPASS_QUERY_PARAM = 'installBypass';
export const INSTALL_CONTEXT_QUERY_PARAM = 'installContext';
export const RETURN_TO_QUERY_PARAM = 'returnTo';

const BASE = 'https://finance.local';

// Backslash, C0/C1 controls, no-break and Unicode space or format characters: none can be part of an app path, and
// several let a URL parser read "/x" as another origin. Written as code-point ranges so the source stays readable.
const UNSAFE_RANGES: ReadonlyArray<readonly [number, number]> = [
  [0x5c, 0x5c], [0x00, 0x1f], [0x7f, 0xa0], [0x1680, 0x1680], [0x180e, 0x180e], [0x2000, 0x200f],
  [0x2028, 0x2029], [0x202f, 0x202f], [0x205f, 0x2060], [0x3000, 0x3000], [0xfeff, 0xfeff],
];

function hasUnsafeCharacter(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (UNSAFE_RANGES.some(([a, b]) => code >= a && code <= b)) return true;
  }
  return false;
}

/**
 * A same-origin app path (with its query and hash), or the fallback. Rejects other origins, protocol-relative URLs,
 * backslashes and control or invisible characters (the Fitness rule, `isSafeAppPath`, in the same strictness).
 */
export function normalizeLocalPath(raw: string | null | undefined, fallback = '/'): string {
  const candidate = raw?.trim();
  if (!candidate || !candidate.startsWith('/') || candidate.startsWith('//')) return fallback;
  if (hasUnsafeCharacter(candidate)) return fallback;
  try {
    const parsed = new URL(candidate, BASE);
    if (parsed.origin !== BASE) return fallback;
    return `${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return fallback;
  }
}

/** `/install?returnTo=<path>`: where the gate sends a browser tab. Never loops back to /install itself. */
export function getInstallRouteHrefForReturnTo(returnTo: string | null | undefined): string {
  const target = normalizeLocalPath(returnTo);
  const route = new URL(INSTALL_ROUTE, BASE);
  if (new URL(target, BASE).pathname !== INSTALL_ROUTE) route.searchParams.set(RETURN_TO_QUERY_PARAM, target);
  return `${route.pathname}${route.search}`;
}

/** The QA bypass link: the target with `installBypass=1`. Honoured only by dev and test builds (see gate.ts). */
export function getInstallBypassHref(returnTo: string | null | undefined): string {
  const target = new URL(normalizeLocalPath(returnTo), BASE);
  target.searchParams.set(INSTALL_BYPASS_QUERY_PARAM, '1');
  return `${target.pathname}${target.search}${target.hash}`;
}

/** Where an installed or standalone app goes from /install: the saved destination, never /install itself. */
export function getInstalledAppHref(returnTo: string | null | undefined): string {
  const target = normalizeLocalPath(returnTo);
  return new URL(target, BASE).pathname === INSTALL_ROUTE ? '/' : target;
}

function trimSlashes(url: string): string {
  return url.replace(/\/+$/, '');
}

export function getCanonicalInstallUrl(config: InstallConfig = FINANCE_INSTALL_CONFIG): string {
  return `${trimSlashes(config.origin)}${INSTALL_ROUTE}`;
}

/** The install link with a forced install context (for example `ios-safari` for a hand-off out of an in-app browser). */
export function getInstallUrlForContext(installContext: string | null | undefined, config: InstallConfig = FINANCE_INSTALL_CONFIG): string {
  const url = new URL(getCanonicalInstallUrl(config));
  if (installContext) url.searchParams.set(INSTALL_CONTEXT_QUERY_PARAM, installContext);
  return trimSlashes(url.toString());
}

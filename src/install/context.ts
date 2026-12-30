// The Fitness-shaped install context, built from the app-kit install controller's state.
//
// The kit (`@fawxzzy/app-kit/install`, v0.1.0) is the only source of install state here: platform, standalone,
// installed, canPrompt and the iOS in-app flag come from `controller.getState()`. The kit does not say which browser
// this is (Chrome, Edge, Safari, Firefox), so `classifyBrowser` reads that one thing from the user-agent, with
// Fitness's order and exclusions. The in-app pattern is the kit's own (isIosInAppBrowser), not a second copy.
//
// Fitness derives the same fields twice, once from the browser and once per QA override. Here both go through
// `deriveContext`, so the formulas exist once.
import { isIosInAppBrowser, type InstallState } from '@fawxzzy/app-kit/install';

export type InstallPlatform = 'ios' | 'android' | 'desktop' | 'unknown';
export type InstallBrowserKind = 'safari' | 'chrome' | 'edge' | 'firefox' | 'inApp' | 'unknown';

export interface InstallContext {
  platform: InstallPlatform;
  browserKind: InstallBrowserKind;
  isIOS: boolean;
  isAndroid: boolean;
  isInAppBrowser: boolean;
  isSafari: boolean;
  isStandalone: boolean;
  isBrowserTab: boolean;
  hasSupportedInstallPath: boolean;
  canUseNativeInstallPrompt: boolean;
  shouldShowIOSOpenInSafariGate: boolean;
  shouldShowIOSAddToHomeScreenGate: boolean;
  shouldBlockAppAccess: boolean;
  shouldAllowAppAccess: boolean;
}

export const INSTALL_CONTEXT_OVERRIDES = [
  'ios-inapp',
  'ios-safari',
  'ios-standalone',
  'android',
  'android-chrome',
  'desktop',
  'desktop-windows-edge',
  'desktop-windows-chrome',
  'desktop-macos-safari',
  'desktop-macos-chrome',
] as const;
export type InstallContextOverride = (typeof INSTALL_CONTEXT_OVERRIDES)[number];

export function parseOverride(raw: string | null | undefined): InstallContextOverride | null {
  return (INSTALL_CONTEXT_OVERRIDES as readonly string[]).includes(raw ?? '') ? (raw as InstallContextOverride) : null;
}

// Fitness's exclusion list: browsers that carry "Safari" in the user-agent but are not Safari.
const SAFARI_EXCLUSION = /(CriOS|FxiOS|EdgiOS|OPiOS|OPT\/|DuckDuckGo|YaBrowser)/i;

/** The kit's in-app pattern applies to any platform here (Fitness applies it on Android and desktop too). */
export function isInAppUserAgent(userAgent: string): boolean {
  return isIosInAppBrowser({ userAgent, platform: 'MacIntel', maxTouchPoints: 5 });
}

export function classifyBrowser(userAgent: string): { browserKind: InstallBrowserKind; isInAppBrowser: boolean; isSafari: boolean } {
  const isInAppBrowser = isInAppUserAgent(userAgent);
  const isSafari = /Safari/i.test(userAgent) && !SAFARI_EXCLUSION.test(userAgent) && !isInAppBrowser;
  let browserKind: InstallBrowserKind = 'unknown';
  if (isInAppBrowser) browserKind = 'inApp';
  else if (/EdgA|EdgiOS|Edg/i.test(userAgent)) browserKind = 'edge';
  else if (/FxiOS|Firefox/i.test(userAgent)) browserKind = 'firefox';
  else if (/CriOS|Chrome/i.test(userAgent)) browserKind = 'chrome';
  else if (isSafari) browserKind = 'safari';
  return { browserKind, isInAppBrowser, isSafari };
}

interface Facts {
  platform: InstallPlatform;
  browserKind: InstallBrowserKind;
  isInAppBrowser: boolean;
  isSafari: boolean;
  isStandalone: boolean;
  canUseNativeInstallPrompt: boolean;
}

function deriveContext(f: Facts): InstallContext {
  const isIOS = f.platform === 'ios';
  const shouldShowIOSOpenInSafariGate = isIOS && f.isInAppBrowser && !f.isStandalone;
  const shouldShowIOSAddToHomeScreenGate = isIOS && !f.isInAppBrowser && f.isSafari && !f.isStandalone;
  // Same policy as Fitness: only the installed shell opens the app, so never suggest a menu install in a browser that
  // cannot create that shell.
  const hasSupportedInstallPath =
    f.isStandalone ||
    (isIOS ? f.isSafari && !f.isInAppBrowser : f.browserKind === 'chrome' || f.browserKind === 'edge' || f.browserKind === 'safari');
  return {
    platform: f.platform,
    browserKind: f.browserKind,
    isIOS,
    isAndroid: f.platform === 'android',
    isInAppBrowser: f.isInAppBrowser,
    isSafari: f.isSafari,
    isStandalone: f.isStandalone,
    isBrowserTab: !f.isStandalone,
    hasSupportedInstallPath,
    canUseNativeInstallPrompt: f.canUseNativeInstallPrompt,
    shouldShowIOSOpenInSafariGate,
    shouldShowIOSAddToHomeScreenGate,
    shouldBlockAppAccess: !f.isStandalone,
    shouldAllowAppAccess: f.isStandalone,
  };
}

const OVERRIDE_FACTS: Record<InstallContextOverride, Omit<Facts, 'canUseNativeInstallPrompt'>> = {
  'ios-inapp': { platform: 'ios', browserKind: 'inApp', isInAppBrowser: true, isSafari: false, isStandalone: false },
  'ios-safari': { platform: 'ios', browserKind: 'safari', isInAppBrowser: false, isSafari: true, isStandalone: false },
  'ios-standalone': { platform: 'ios', browserKind: 'safari', isInAppBrowser: false, isSafari: true, isStandalone: true },
  android: { platform: 'android', browserKind: 'chrome', isInAppBrowser: false, isSafari: false, isStandalone: false },
  'android-chrome': { platform: 'android', browserKind: 'chrome', isInAppBrowser: false, isSafari: false, isStandalone: false },
  desktop: { platform: 'desktop', browserKind: 'chrome', isInAppBrowser: false, isSafari: false, isStandalone: false },
  'desktop-windows-chrome': { platform: 'desktop', browserKind: 'chrome', isInAppBrowser: false, isSafari: false, isStandalone: false },
  'desktop-windows-edge': { platform: 'desktop', browserKind: 'edge', isInAppBrowser: false, isSafari: false, isStandalone: false },
  'desktop-macos-chrome': { platform: 'desktop', browserKind: 'chrome', isInAppBrowser: false, isSafari: false, isStandalone: false },
  'desktop-macos-safari': { platform: 'desktop', browserKind: 'safari', isInAppBrowser: false, isSafari: true, isStandalone: false },
};

export interface BuildContextInput {
  /** `controller.getState()` from the kit install controller. */
  state: Pick<InstallState, 'platform' | 'standalone' | 'canPrompt' | 'iosInAppBrowser'>;
  userAgent: string;
  /** A `?installContext=` value. Honoured only when `allowOverride` is true (the /install route sets it). */
  override?: string | null;
  allowOverride?: boolean;
}

export function buildInstallContext({ state, userAgent, override, allowOverride = false }: BuildContextInput): InstallContext {
  const forced = allowOverride ? parseOverride(override) : null;
  if (forced) {
    const facts = OVERRIDE_FACTS[forced];
    // Fitness: the standalone override never offers the native prompt; the others keep the real prompt state.
    return deriveContext({ ...facts, canUseNativeInstallPrompt: facts.isStandalone ? false : state.canPrompt });
  }
  const { browserKind, isInAppBrowser, isSafari } = classifyBrowser(userAgent);
  const platform: InstallPlatform = state.platform === 'desktop' && !userAgent ? 'unknown' : state.platform;
  return deriveContext({
    platform,
    browserKind,
    // On iOS the kit's own flag decides; elsewhere the same pattern is applied to the user-agent.
    isInAppBrowser: platform === 'ios' ? state.iosInAppBrowser : isInAppBrowser,
    isSafari: platform === 'ios' ? isSafari && !state.iosInAppBrowser : isSafari,
    isStandalone: state.standalone,
    canUseNativeInstallPrompt: state.canPrompt,
  });
}

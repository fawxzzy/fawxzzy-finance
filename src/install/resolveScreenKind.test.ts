// Parity table for the resolver: each row is a situation from Fitness's own tests
// (getInstallContext.test.ts, InstallRouteSurface.test.tsx) with the kind Fitness's resolver gives it. The browsers go
// through the real kit controller, so this also proves the context is built from the kit state.
import { describe, expect, it } from 'vitest';
import { INSTALL_SCREEN_KINDS, resolveInstallScreenKind, type InstallScreenKind } from './resolveScreenKind';
import { BROWSERS, contextFor, type FakeBrowser } from './testing';

interface Row {
  name: string;
  browser: FakeBrowser;
  prompt?: boolean;
  override?: string;
  installed?: boolean;
  kind: InstallScreenKind;
}

const rows: Row[] = [
  { name: 'iPhone Safari tab', browser: BROWSERS.iphoneSafari, kind: 'ios-safari' },
  { name: 'iPadOS Safari (Mac platform with touch)', browser: BROWSERS.ipadOsSafari, kind: 'ios-safari' },
  { name: 'iPhone TikTok browser', browser: BROWSERS.iphoneTikTok, kind: 'ios-inapp' },
  { name: 'iPhone link-in-bio browser', browser: BROWSERS.iphoneLinkMe, kind: 'ios-inapp' },
  { name: 'iPhone Chrome (cannot install)', browser: BROWSERS.iphoneChrome, kind: 'unsupported' },
  { name: 'Android Chrome with the prompt', browser: BROWSERS.androidChrome, prompt: true, kind: 'prompt' },
  { name: 'Android Chrome without the prompt', browser: BROWSERS.androidChrome, kind: 'manual' },
  { name: 'Android in-app browser', browser: BROWSERS.androidInstagram, kind: 'unsupported' },
  { name: 'Windows Chrome without the prompt', browser: BROWSERS.windowsChrome, kind: 'desktop' },
  { name: 'Windows Chrome with the prompt', browser: BROWSERS.windowsChrome, prompt: true, kind: 'prompt' },
  { name: 'Windows Edge', browser: BROWSERS.windowsEdge, kind: 'desktop' },
  { name: 'Windows Firefox', browser: BROWSERS.windowsFirefox, kind: 'unsupported' },
  { name: 'macOS Safari', browser: BROWSERS.macSafari, kind: 'desktop-safari' },
  { name: 'install finished in this tab (appinstalled)', browser: BROWSERS.windowsChrome, installed: true, kind: 'installed' },
  // Overrides, honoured on /install (allowOverride) exactly as Fitness's `?installContext=`.
  { name: 'override ios-inapp', browser: BROWSERS.windowsChrome, override: 'ios-inapp', kind: 'ios-inapp' },
  { name: 'override ios-safari', browser: BROWSERS.windowsChrome, override: 'ios-safari', kind: 'ios-safari' },
  { name: 'override android', browser: BROWSERS.windowsChrome, override: 'android', kind: 'manual' },
  { name: 'override android-chrome with the prompt', browser: BROWSERS.windowsChrome, prompt: true, override: 'android-chrome', kind: 'prompt' },
  { name: 'override desktop', browser: BROWSERS.macSafari, override: 'desktop', kind: 'desktop' },
  { name: 'override desktop-windows-edge', browser: BROWSERS.macSafari, override: 'desktop-windows-edge', kind: 'desktop' },
  { name: 'override desktop-windows-chrome', browser: BROWSERS.macSafari, override: 'desktop-windows-chrome', kind: 'desktop' },
  { name: 'override desktop-macos-chrome', browser: BROWSERS.macSafari, override: 'desktop-macos-chrome', kind: 'desktop' },
  { name: 'override desktop-macos-safari', browser: BROWSERS.windowsChrome, override: 'desktop-macos-safari', kind: 'desktop-safari' },
];

describe('resolveInstallScreenKind parity with Fitness', () => {
  it.each(rows)('$name -> $kind', ({ browser, prompt, override, installed, kind }) => {
    const context = contextFor(browser, { ...(prompt ? { prompt } : {}), ...(override ? { override, allowOverride: true } : {}) });
    expect(resolveInstallScreenKind(context, { isInstalled: installed ?? false })).toBe(kind);
  });

  it('covers all eight kinds', () => {
    expect(new Set(rows.map((row) => row.kind))).toEqual(new Set(INSTALL_SCREEN_KINDS.filter((kind) => kind !== 'unsupported' || true)));
    expect(INSTALL_SCREEN_KINDS).toHaveLength(8);
  });

  it('precedence: installed beats every gate; in-app beats Safari; unsupported beats the prompt', () => {
    const base = { platform: 'ios', browserKind: 'safari', hasSupportedInstallPath: true, canUseNativeInstallPrompt: true } as const;
    expect(resolveInstallScreenKind({ ...base, shouldShowIOSOpenInSafariGate: true, shouldShowIOSAddToHomeScreenGate: true }, { isInstalled: true })).toBe('installed');
    expect(resolveInstallScreenKind({ ...base, shouldShowIOSOpenInSafariGate: true, shouldShowIOSAddToHomeScreenGate: true })).toBe('ios-inapp');
    expect(resolveInstallScreenKind({ ...base, shouldShowIOSOpenInSafariGate: false, shouldShowIOSAddToHomeScreenGate: true })).toBe('ios-safari');
    expect(
      resolveInstallScreenKind({ ...base, hasSupportedInstallPath: false, shouldShowIOSOpenInSafariGate: false, shouldShowIOSAddToHomeScreenGate: false }),
    ).toBe('unsupported');
  });

  it('an override is ignored unless the caller allows it (protected routes cannot bypass by query string)', () => {
    const context = contextFor(BROWSERS.iphoneTikTok, { override: 'desktop', allowOverride: false });
    expect(context.isInAppBrowser).toBe(true);
    expect(resolveInstallScreenKind(context)).toBe('ios-inapp');
  });
});

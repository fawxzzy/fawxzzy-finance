// Context cases lifted from Fitness's getInstallContext.test.ts, run through the kit controller.
import { describe, expect, it } from 'vitest';
import { createInstallController } from '@fawxzzy/app-kit/install';
import { buildInstallContext, classifyBrowser, parseOverride } from './context';
import { BROWSERS, UA, contextFor, fakeWindow, promptEvent } from './testing';

describe('install context from the kit controller state', () => {
  it('iPhone Safari tab: add-to-home-screen gate, blocked', () => {
    const c = contextFor(BROWSERS.iphoneSafari);
    expect(c).toMatchObject({
      platform: 'ios', isIOS: true, isSafari: true, browserKind: 'safari', isInAppBrowser: false,
      shouldShowIOSAddToHomeScreenGate: true, shouldShowIOSOpenInSafariGate: false,
      hasSupportedInstallPath: true, shouldBlockAppAccess: true, shouldAllowAppAccess: false, isBrowserTab: true,
    });
  });

  it.each([
    ['TikTok', BROWSERS.iphoneTikTok],
    ['LinkMe', BROWSERS.iphoneLinkMe],
  ])('iPhone %s in-app browser: open-in-Safari gate', (_name, browser) => {
    const c = contextFor(browser);
    expect(c).toMatchObject({ isInAppBrowser: true, isSafari: false, browserKind: 'inApp', shouldShowIOSOpenInSafariGate: true, hasSupportedInstallPath: false });
  });

  it('iPhone Chrome is not Safari and has no install path', () => {
    const c = contextFor(BROWSERS.iphoneChrome);
    expect(c).toMatchObject({ isSafari: false, browserKind: 'chrome', hasSupportedInstallPath: false, shouldShowIOSAddToHomeScreenGate: false });
  });

  it('iPadOS (Mac platform with touch) counts as iOS Safari', () => {
    expect(contextFor(BROWSERS.ipadOsSafari)).toMatchObject({ platform: 'ios', isIOS: true, shouldShowIOSAddToHomeScreenGate: true });
  });

  it('standalone: allowed, never blocked', () => {
    const c = contextFor({ ...BROWSERS.iphoneSafari, standalone: true });
    expect(c).toMatchObject({ isStandalone: true, isBrowserTab: false, shouldAllowAppAccess: true, shouldBlockAppAccess: false, shouldShowIOSAddToHomeScreenGate: false });
  });

  it('Android Chrome: prompt only once the kit has captured beforeinstallprompt', () => {
    expect(contextFor(BROWSERS.androidChrome)).toMatchObject({ platform: 'android', isAndroid: true, canUseNativeInstallPrompt: false, hasSupportedInstallPath: true });
    expect(contextFor(BROWSERS.androidChrome, { prompt: true }).canUseNativeInstallPrompt).toBe(true);
  });

  it('the prompt state comes from the kit controller, which captures the event before any screen reads it', () => {
    const win = fakeWindow(BROWSERS.windowsChrome);
    const controller = createInstallController({ window: win });
    expect(controller.getState().canPrompt).toBe(false);
    win.emit('beforeinstallprompt', promptEvent());
    expect(buildInstallContext({ state: controller.getState(), userAgent: UA.windowsChrome }).canUseNativeInstallPrompt).toBe(true);
    controller.destroy();
  });

  it.each([
    ['Windows Chrome', BROWSERS.windowsChrome, 'chrome', true],
    ['Windows Edge', BROWSERS.windowsEdge, 'edge', true],
    ['macOS Safari', BROWSERS.macSafari, 'safari', true],
    ['Windows Firefox', BROWSERS.windowsFirefox, 'firefox', false],
  ])('desktop %s', (_name, browser, browserKind, supported) => {
    const c = contextFor(browser);
    expect(c).toMatchObject({ platform: 'desktop', browserKind, hasSupportedInstallPath: supported });
  });

  it('an override is ignored unless allowed, and an unknown override is ignored even when allowed', () => {
    expect(contextFor(BROWSERS.windowsChrome, { override: 'ios-safari' }).platform).toBe('desktop');
    expect(contextFor(BROWSERS.windowsChrome, { override: 'nonsense', allowOverride: true }).platform).toBe('desktop');
    expect(contextFor(BROWSERS.windowsChrome, { override: 'ios-safari', allowOverride: true }).platform).toBe('ios');
    expect(parseOverride('ios-standalone')).toBe('ios-standalone');
    expect(parseOverride('x')).toBeNull();
    expect(parseOverride(null)).toBeNull();
  });

  it('ios-standalone override is standalone and never offers the native prompt', () => {
    const c = contextFor(BROWSERS.windowsChrome, { prompt: true, override: 'ios-standalone', allowOverride: true });
    expect(c).toMatchObject({ isStandalone: true, canUseNativeInstallPrompt: false, shouldAllowAppAccess: true });
  });

  it.each([
    [UA.iphoneSafari, 'safari'],
    [UA.iphoneChrome, 'chrome'],
    [UA.androidChrome, 'chrome'],
    [UA.windowsEdge, 'edge'],
    [UA.windowsFirefox, 'firefox'],
    [UA.macSafari, 'safari'],
    [UA.iphoneTikTok, 'inApp'],
    ['', 'unknown'],
  ])('classifyBrowser(%#) -> %s', (userAgent, kind) => {
    expect(classifyBrowser(userAgent).browserKind).toBe(kind);
  });
});

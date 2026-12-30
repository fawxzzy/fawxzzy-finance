// Test helpers: a real kit install controller over a fake window, so tests exercise the same state source the app uses.
import { createInstallController, type InstallController, type InstallWindowLike } from '@fawxzzy/app-kit/install';
import { buildInstallContext, type InstallContext } from './context';

export const UA = {
  iphoneSafari:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1',
  iphoneTikTok:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 TikTok 37.1.0',
  iphoneLinkMe:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 LinkMe/2.0',
  iphoneChrome:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/123.0.0.0 Mobile/15E148 Safari/604.1',
  ipadOsSafari:
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1',
  androidChrome:
    'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/123.0.0.0 Mobile Safari/537.36',
  androidInstagram:
    'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/123.0.0.0 Mobile Safari/537.36 Instagram 320.0.0',
  windowsChrome:
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/123.0.0.0 Safari/537.36',
  windowsEdge:
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/123.0.0.0 Safari/537.36 Edg/123.0.0.0',
  windowsFirefox: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:128.0) Gecko/20100101 Firefox/128.0',
  macSafari:
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_5) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15',
} as const;

export interface FakeBrowser {
  userAgent: string;
  platform: string;
  maxTouchPoints: number;
  standalone?: boolean;
}

export const BROWSERS = {
  iphoneSafari: { userAgent: UA.iphoneSafari, platform: 'iPhone', maxTouchPoints: 5 },
  iphoneTikTok: { userAgent: UA.iphoneTikTok, platform: 'iPhone', maxTouchPoints: 5 },
  iphoneLinkMe: { userAgent: UA.iphoneLinkMe, platform: 'iPhone', maxTouchPoints: 5 },
  iphoneChrome: { userAgent: UA.iphoneChrome, platform: 'iPhone', maxTouchPoints: 5 },
  ipadOsSafari: { userAgent: UA.ipadOsSafari, platform: 'MacIntel', maxTouchPoints: 5 },
  androidChrome: { userAgent: UA.androidChrome, platform: 'Linux armv8l', maxTouchPoints: 5 },
  androidInstagram: { userAgent: UA.androidInstagram, platform: 'Linux armv8l', maxTouchPoints: 5 },
  windowsChrome: { userAgent: UA.windowsChrome, platform: 'Win32', maxTouchPoints: 0 },
  windowsEdge: { userAgent: UA.windowsEdge, platform: 'Win32', maxTouchPoints: 0 },
  windowsFirefox: { userAgent: UA.windowsFirefox, platform: 'Win32', maxTouchPoints: 0 },
  macSafari: { userAgent: UA.macSafari, platform: 'MacIntel', maxTouchPoints: 0 },
} satisfies Record<string, FakeBrowser>;

export interface FakeWindow extends InstallWindowLike {
  emit(type: string, event?: Event): void;
}

export function fakeWindow(browser: FakeBrowser): FakeWindow {
  const listeners = new Map<string, Set<(event: Event) => void>>();
  const store = new Map<string, string>();
  return {
    navigator: { ...browser },
    localStorage: {
      getItem: (key) => store.get(key) ?? null,
      setItem: (key, value) => void store.set(key, value),
      removeItem: (key) => void store.delete(key),
    },
    matchMedia: () => ({ matches: false }),
    addEventListener(type, listener) {
      const set = listeners.get(type) ?? new Set();
      set.add(listener);
      listeners.set(type, set);
    },
    removeEventListener(type, listener) {
      listeners.get(type)?.delete(listener);
    },
    emit(type, event = new Event(type)) {
      listeners.get(type)?.forEach((listener) => listener(event));
    },
  };
}

/** A beforeinstallprompt event the kit accepts (it only needs a prompt() function). */
export function promptEvent(outcome: 'accepted' | 'dismissed' = 'accepted'): Event {
  const event = new Event('beforeinstallprompt') as Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: typeof outcome }> };
  event.prompt = () => Promise.resolve();
  event.userChoice = Promise.resolve({ outcome });
  return event;
}

export function controllerFor(browser: FakeBrowser, options: { prompt?: boolean } = {}): { controller: InstallController; win: FakeWindow } {
  const win = fakeWindow(browser);
  const controller = createInstallController({ window: win });
  if (options.prompt) win.emit('beforeinstallprompt', promptEvent());
  return { controller, win };
}

export function contextFor(browser: FakeBrowser, options: { prompt?: boolean; override?: string; allowOverride?: boolean } = {}): InstallContext {
  const { controller } = controllerFor(browser, options);
  const result = buildInstallContext({
    state: controller.getState(),
    userAgent: browser.userAgent,
    ...(options.override !== undefined ? { override: options.override } : {}),
    allowOverride: options.allowOverride ?? false,
  });
  controller.destroy();
  return result;
}

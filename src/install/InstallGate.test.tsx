// The gate and the /install route, end to end over a real kit controller on a fake window.
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { InstallGate } from './InstallGate';
import { InstallRoute } from './InstallRoute';
import { BROWSERS, UA, controllerFor, type FakeBrowser } from './testing';

afterEach(() => {
  cleanup();
  window.history.replaceState(null, '', '/');
  vi.restoreAllMocks();
});

const go = (url: string) => window.history.replaceState(null, '', url);
const where = () => window.location.pathname + window.location.search;

function mountGate(browser: FakeBrowser, options: { exempt?: boolean; prompt?: boolean } = {}) {
  const { controller, win } = controllerFor(browser, options);
  // The route reads the page user-agent for the browser name (the kit state has platform and flags only).
  vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(browser.userAgent);
  const view = render(
    <InstallGate controller={controller} exempt={options.exempt ?? false}>
      <div data-testid="the-app">app</div>
    </InstallGate>,
  );
  return { controller, win, view };
}

describe('InstallGate', () => {
  it('a browser tab on an app path is replaced by /install?returnTo=<path+search> and shows the install screen', async () => {
    go('/bills?x=1');
    mountGate(BROWSERS.iphoneSafari);
    await waitFor(() => expect(screen.getByTestId('install-shell')).toBeTruthy());
    expect(where()).toBe('/install?returnTo=%2Fbills%3Fx%3D1');
    expect(screen.queryByTestId('the-app')).toBeNull();
    expect(screen.getByTestId('install-shell').getAttribute('data-install-kind')).toBe('ios-safari');
  });

  it('the redirect replaces history (Back does not return to a gated page)', async () => {
    go('/bills');
    const length = window.history.length;
    mountGate(BROWSERS.windowsChrome);
    await waitFor(() => expect(where()).toBe('/install?returnTo=%2Fbills'));
    expect(window.history.length).toBe(length);
  });

  it('standalone opens the app straight away, no redirect', () => {
    go('/bills');
    mountGate({ ...BROWSERS.iphoneSafari, standalone: true });
    expect(screen.getByTestId('the-app')).toBeTruthy();
    expect(where()).toBe('/bills');
  });

  it('exempt (test mode or installBypass, decided at boot) opens the app, so the emulation harness reaches every screen', () => {
    go('/bills?test=1');
    mountGate(BROWSERS.windowsChrome, { exempt: true });
    expect(screen.getByTestId('the-app')).toBeTruthy();
    expect(where()).toBe('/bills?test=1');
  });

  it('exempt still shows /install when asked for it (so every kind can be captured in test mode)', () => {
    go('/install?test=1&installContext=ios-safari');
    mountGate(BROWSERS.windowsChrome, { exempt: true });
    expect(screen.getByTestId('install-shell').getAttribute('data-install-kind')).toBe('ios-safari');
  });

  it('sign-in return in an ordinary browser tab is passed through untouched (code, state, URL)', () => {
    go('/?code=abc&state=xyz');
    mountGate(BROWSERS.windowsChrome);
    expect(screen.getByTestId('the-app')).toBeTruthy();
    expect(where()).toBe('/?code=abc&state=xyz');
  });

  it('sign-in return in the installed app is passed through too', () => {
    go('/?code=abc&state=xyz');
    mountGate({ ...BROWSERS.iphoneSafari, standalone: true });
    expect(screen.getByTestId('the-app')).toBeTruthy();
    expect(where()).toBe('/?code=abc&state=xyz');
  });

  it('a refused sign-in return (?error&state) is passed through', () => {
    go('/?error=access_denied&state=xyz');
    mountGate(BROWSERS.windowsChrome);
    expect(screen.getByTestId('the-app')).toBeTruthy();
  });

  it('sign-out return (/) in the installed app and in an exempt tab opens the app; in a plain tab it is gated like any app path', async () => {
    go('/');
    const standalone = mountGate({ ...BROWSERS.androidChrome, standalone: true });
    expect(screen.getByTestId('the-app')).toBeTruthy();
    standalone.view.unmount();
    mountGate(BROWSERS.androidChrome, { exempt: true });
    expect(screen.getByTestId('the-app')).toBeTruthy();
    cleanup();
    mountGate(BROWSERS.androidChrome);
    await waitFor(() => expect(where()).toBe('/install?returnTo=%2F'));
  });

  it('installing in this tab (appinstalled) shows the installed screen', async () => {
    go('/install');
    const { win } = mountGate(BROWSERS.windowsChrome);
    expect(screen.getByTestId('install-shell').getAttribute('data-install-kind')).toBe('desktop');
    act(() => win.emit('appinstalled'));
    await waitFor(() => expect(screen.getByTestId('install-installed')).toBeTruthy());
  });
});

describe('InstallRoute', () => {
  it('standalone on /install goes to the saved returnTo, never to /install', async () => {
    go('/install?returnTo=%2Fbills');
    const { controller } = controllerFor({ ...BROWSERS.iphoneSafari, standalone: true });
    render(<InstallRoute controller={controller} search="?returnTo=%2Fbills" userAgent={UA.iphoneSafari} />);
    await waitFor(() => expect(where()).toBe('/bills'));
  });

  it('standalone with no or unsafe returnTo goes to /', async () => {
    go('/install?returnTo=https%3A%2F%2Fevil.example');
    const { controller } = controllerFor({ ...BROWSERS.iphoneSafari, standalone: true });
    render(<InstallRoute controller={controller} search="?returnTo=https%3A%2F%2Fevil.example" userAgent={UA.iphoneSafari} />);
    await waitFor(() => expect(where()).toBe('/'));
  });

  it('?installContext= picks any kind on /install (QA override is honoured here only)', () => {
    const { controller } = controllerFor(BROWSERS.windowsChrome);
    render(<InstallRoute controller={controller} search="?installContext=ios-inapp" userAgent={UA.windowsChrome} />);
    expect(screen.getByTestId('install-shell').getAttribute('data-install-kind')).toBe('ios-inapp');
  });

  it('the Install button runs the kit controller prompt', async () => {
    const { controller } = controllerFor(BROWSERS.windowsChrome, { prompt: true });
    const prompt = vi.spyOn(controller, 'prompt');
    render(<InstallRoute controller={controller} search="" userAgent={UA.windowsChrome} />);
    expect(screen.getByTestId('install-shell').getAttribute('data-install-kind')).toBe('prompt');
    await act(async () => screen.getByRole('button', { name: 'Install' }).click());
    expect(prompt).toHaveBeenCalledOnce();
  });

  it('Copy link copies the canonical install URL and then reads Link copied', async () => {
    const writeText = vi.fn(async () => undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    const { controller } = controllerFor(BROWSERS.macSafari);
    render(<InstallRoute controller={controller} search="" userAgent={UA.macSafari} />);
    await act(async () => screen.getByRole('button', { name: 'Copy link' }).click());
    expect(writeText).toHaveBeenCalledWith('https://finance.fawxzzy.com/install');
    expect(await screen.findByRole('button', { name: 'Link copied' })).toBeTruthy();
  });

  it('a failed copy shows nothing on the dock (no error on the dock)', async () => {
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: async () => Promise.reject(new Error('no')) }, configurable: true });
    const { controller } = controllerFor(BROWSERS.macSafari);
    render(<InstallRoute controller={controller} search="" userAgent={UA.macSafari} />);
    await act(async () => screen.getByRole('button', { name: 'Copy link' }).click());
    expect(screen.getByTestId('auth-dock').textContent).toBe('Copy link');
    expect(screen.queryByRole('alert')).toBeNull();
  });
});

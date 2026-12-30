// Start-up never leaves the page empty: a hung boot, a rejected boot and a render crash all end on a screen.
import { act } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen } from '@testing-library/react';
import type { InstallController, InstallState } from '@fawxzzy/app-kit/install';
import { createMemoryRepository } from '../data/memory-repository';
import { createFinanceStore } from '../shell/store';
import type { Boot } from '../shell/bootstrap';
import { BOOT_RECOVERY_COPY } from './BootRecovery';
import { BOOT_TIMEOUT_MS, BOOT_TIMEOUT_SIGN_IN_RETURN_MS, bootTimeoutFor, startApp, type StartDeps } from './start';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
// Static import: the mount module pulls in the whole App; loading it inside the first test cost ~4-5 s under suite load.
import { mountFinance } from './mount';

const fakeTimers = () => {
  const queue: { run: () => void; ms: number; id: number }[] = [];
  let next = 1;
  return {
    queue,
    setTimeout: (run: () => void, ms: number) => {
      const id = next++;
      queue.push({ run, ms, id });
      return id;
    },
    clearTimeout: (id: unknown) => {
      const index = queue.findIndex((item) => item.id === id);
      if (index >= 0) queue.splice(index, 1);
    },
    fire(ms: number) {
      for (const item of queue.filter((entry) => entry.ms === ms)) {
        queue.splice(queue.indexOf(item), 1);
        item.run();
      }
    },
  };
};

function deps(boot: () => Promise<{ leaving?: boolean }>) {
  const timers = fakeTimers();
  const calls: string[] = [];
  const d: StartDeps<{ leaving?: boolean }> = {
    boot,
    localBoot: () => ({ leaving: false }),
    renderApp: () => calls.push('app'),
    renderRecovery: (reason) => calls.push(`recovery:${reason}`),
    afterFirstPaint: () => calls.push('fade'),
    dismissSplash: () => calls.push('splash-gone'),
    reload: () => calls.push('reload'),
    setTimeout: timers.setTimeout,
    clearTimeout: timers.clearTimeout,
    bootTimeoutMs: 10_000,
    navigationTimeoutMs: 9_000,
  };
  return { d, timers, calls };
}

describe('startApp', () => {
  it('a resolved boot renders the app, then fades the splash; the watchdog is cleared', async () => {
    const { d, timers, calls } = deps(async () => ({}));
    expect(await startApp(d)).toBe('app');
    expect(calls).toEqual(['app', 'fade']);
    expect(timers.queue).toHaveLength(0);
  });

  it('a boot that never resolves shows the recovery screen (splash removed first), not a blank page', async () => {
    const { d, timers, calls } = deps(() => new Promise(() => undefined));
    const outcome = startApp(d);
    timers.fire(10_000);
    expect(await outcome).toBe('recovery-slow');
    expect(calls).toEqual(['splash-gone', 'recovery:slow']);
  });

  it('a rejected boot shows the recovery screen and reports the error', async () => {
    const report = vi.fn();
    const { d, calls } = deps(async () => Promise.reject(new Error('chunk failed')));
    expect(await startApp({ ...d, report })).toBe('recovery-failed');
    expect(calls).toEqual(['splash-gone', 'recovery:failed']);
    expect(report).toHaveBeenCalledOnce();
  });

  it('a boot that resolves after the recovery screen does not swap the page under the person', async () => {
    let finish: (value: object) => void = () => undefined;
    const { d, timers, calls } = deps(() => new Promise((ok) => (finish = ok)));
    const outcome = startApp(d);
    timers.fire(10_000);
    finish({});
    await outcome;
    await Promise.resolve();
    expect(calls).toEqual(['splash-gone', 'recovery:slow']);
  });

  it('recovery actions: Try again reloads, Continue without an account opens the device-only app', async () => {
    let actions: { retry(): void; continueLocal(): void } | undefined;
    const { d, calls } = deps(async () => Promise.reject(new Error('x')));
    await startApp({ ...d, renderRecovery: (_r, a) => (actions = a) });
    actions?.retry();
    actions?.continueLocal();
    expect(calls).toEqual(['splash-gone', 'reload', 'app', 'fade']);
  });

  it('leaving for the account host keeps the splash up; if the page never leaves, the app opens after the navigation timeout', async () => {
    const { d, timers, calls } = deps(async () => ({ leaving: true }));
    const outcome = startApp(d);
    await Promise.resolve();
    await Promise.resolve();
    expect(calls).toEqual([]);
    expect(timers.queue.map((item) => item.ms)).toEqual([9_000]);
    timers.fire(9_000);
    expect(await outcome).toBe('leaving-then-app');
    expect(calls).toEqual(['app', 'fade']);
  });
});

// The real React mount (jsdom): #root ends with visible content in every failure path.
describe('mountFinance', () => {
  const standaloneController = (): InstallController => {
    const state: InstallState = { platform: 'ios', standalone: true, installed: true, canPrompt: false, showIosHint: false, iosInAppBrowser: false };
    return { getState: () => state, subscribe: () => () => undefined, prompt: async () => 'unavailable', dismissIosHint: () => undefined, destroy: () => undefined };
  };

  async function mount(boot: () => Promise<Boot>, overrides: { bootTimeoutMs?: number } = {}): Promise<{ element: HTMLElement; reload: ReturnType<typeof vi.fn>; report: ReturnType<typeof vi.fn> }> {
    document.body.innerHTML = '<div id="root"></div>';
    const element = document.getElementById('root')!;
    const reload = vi.fn();
    const report = vi.fn();
    let outcome: Promise<unknown> = Promise.resolve();
    await act(async () => {
      outcome = mountFinance({
        element,
        boot,
        localBoot: () => ({ store: createFinanceStore({ repository: createMemoryRepository(), today: '2027-01-18' }), trackDeviceClock: false }),
        installController: standaloneController(),
        installExempt: false,
        afterFirstPaint: () => undefined,
        dismissSplash: () => undefined,
        reload,
        report,
        bootTimeoutMs: overrides.bootTimeoutMs ?? 50,
      });
      await outcome;
    });
    return { element, reload, report };
  }

  it('a rejected boot leaves the recovery screen in #root, and Try again reloads', async () => {
    const { element, reload } = await mount(async () => Promise.reject(new Error('boom')));
    expect(element.children.length).toBeGreaterThan(0);
    expect(screen.getByRole('heading', { name: BOOT_RECOVERY_COPY.failed.title })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(reload).toHaveBeenCalledOnce();
    cleanup();
  });

  it('a hung boot leaves the recovery screen in #root; Continue without an account opens the app', async () => {
    const { element } = await mount(() => new Promise(() => undefined));
    expect(screen.getByRole('heading', { name: BOOT_RECOVERY_COPY.slow.title })).toBeTruthy();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Continue without an account' }));
    });
    expect(element.querySelector('[role="alert"]')).toBeNull();
    expect(element.children.length).toBeGreaterThan(0);
    cleanup();
  });

  it('a render crash (an exception thrown while rendering) ends on the recovery screen, not an empty root', async () => {
    const store = createFinanceStore({ repository: createMemoryRepository(), today: '2027-01-18' });
    const broken = { ...store, getState: () => { throw new Error('render crash'); } } as unknown as typeof store;
    const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    // Outside act(): act() would rethrow the uncaught render error to the test instead of letting the root handler run,
    // which is exactly the production path under test.
    const actEnv = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean };
    const before = actEnv.IS_REACT_ACT_ENVIRONMENT;
    actEnv.IS_REACT_ACT_ENVIRONMENT = false;
    try {
      document.body.innerHTML = '<div id="root"></div>';
      const element = document.getElementById('root')!;
      const report = vi.fn();
      await mountFinance({
        element,
        boot: async () => ({ store: broken, trackDeviceClock: false }),
        localBoot: () => ({ store, trackDeviceClock: false }),
        installController: standaloneController(),
        installExempt: false,
        afterFirstPaint: () => undefined,
        dismissSplash: () => undefined,
        reload: vi.fn(),
        report,
      });
      for (let i = 0; i < 100 && !element.querySelector('[role="alert"]'); i++) await new Promise((resolve) => setTimeout(resolve, 10));
      expect(report).toHaveBeenCalled();
      expect(element.children.length).toBeGreaterThan(0);
      expect(element.querySelector('h1')?.textContent).toBe(BOOT_RECOVERY_COPY.failed.title);
    } finally {
      actEnv.IS_REACT_ACT_ENVIRONMENT = before;
      errors.mockRestore();
      cleanup();
    }
  });
});

describe('bootTimeoutFor (a sign-in return waits for its code exchange)', () => {
  it('a plain launch keeps the 10 s limit; a sign-in return (code or error with state) gets the longer one', () => {
    expect(bootTimeoutFor('')).toBe(BOOT_TIMEOUT_MS);
    expect(bootTimeoutFor('?notice=unavailable')).toBe(BOOT_TIMEOUT_MS);
    expect(bootTimeoutFor('?code=c&state=s')).toBe(BOOT_TIMEOUT_SIGN_IN_RETURN_MS);
    expect(bootTimeoutFor('?error=access_denied&state=s')).toBe(BOOT_TIMEOUT_SIGN_IN_RETURN_MS);
  });

  it("outlasts the account kit's own token timeout, so the kit's outcome (signed in or its notice) arrives before recovery", () => {
    // The kit's package exports only the import condition and does not export the constant itself, so read its source.
    const source = readFileSync(join(process.cwd(), 'node_modules', '@fawxzzy', 'app-kit', 'dist', 'auth', 'client.js'), 'utf8');
    const match = /TOKEN_TIMEOUT_MS\s*=\s*([\d_]+)/.exec(source);
    expect(match).not.toBeNull();
    const kitTokenTimeout = Number(match?.[1]?.replace(/_/g, ''));
    expect(BOOT_TIMEOUT_SIGN_IN_RETURN_MS).toBeGreaterThanOrEqual(kitTokenTimeout + BOOT_TIMEOUT_MS);
  });

  it('the watchdog uses the limit it is given', async () => {
    const { d, timers } = deps(() => new Promise(() => undefined));
    void startApp({ ...d, bootTimeoutMs: BOOT_TIMEOUT_SIGN_IN_RETURN_MS });
    expect(timers.queue.map((item) => item.ms)).toEqual([BOOT_TIMEOUT_SIGN_IN_RETURN_MS]);
  });
});
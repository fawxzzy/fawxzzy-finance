// The React side of start-up, kept out of main.tsx so a test can mount it: one React root for the app and for the
// recovery screen, the start order from start.ts, and a last-resort handler for a render crash. Without that handler
// an exception thrown while rendering unmounts the whole tree and leaves #root empty (a blank page, the same symptom
// as a rejected boot); with it the recovery screen shows instead.
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import type { InstallController } from '@fawxzzy/app-kit/install';
import { App } from '../App';
import { InstallGate } from '../install/InstallGate';
import type { Boot } from '../shell/bootstrap';
import { BootRecovery, type BootRecoveryReason } from './BootRecovery';
import { startApp, type StartDeps, type StartOutcome } from './start';

export interface MountDeps {
  element: HTMLElement;
  boot(): Promise<Boot>;
  localBoot(): Boot;
  installController: InstallController;
  installExempt: boolean;
  afterFirstPaint(): void;
  dismissSplash(): void;
  reload(): void;
  report(error: unknown): void;
  /** Test seams; default to the real timers and start-up limits. */
  timers?: Pick<StartDeps<Boot>, 'setTimeout' | 'clearTimeout'>;
  bootTimeoutMs?: number;
  navigationTimeoutMs?: number;
}

export function mountFinance(deps: MountDeps): Promise<StartOutcome> {
  let crashed = false;
  const reactRoot = createRoot(deps.element, {
    onUncaughtError(error) {
      deps.report(error);
      if (crashed) return; // the recovery screen itself failed: do not loop
      crashed = true;
      // After an uncaught error React has already unmounted the tree; render the recovery screen on the next task.
      setTimeout(() => {
        deps.dismissSplash();
        renderRecovery('failed', { retry: deps.reload, continueLocal: () => renderApp(deps.localBoot()) });
      }, 0);
    },
  });

  const renderApp = (boot: Boot) =>
    reactRoot.render(
      <StrictMode>
        <InstallGate controller={deps.installController} exempt={deps.installExempt}>
          <App store={boot.store} banner={boot.banner} trackDeviceClock={boot.trackDeviceClock} account={boot.account} accountSource={boot.accountSource} />
        </InstallGate>
      </StrictMode>,
    );

  const renderRecovery = (reason: BootRecoveryReason, actions: { retry(): void; continueLocal(): void }) =>
    reactRoot.render(
      <StrictMode>
        <BootRecovery reason={reason} onRetry={actions.retry} onContinue={actions.continueLocal} />
      </StrictMode>,
    );

  return startApp<Boot>({
    boot: deps.boot,
    localBoot: deps.localBoot,
    renderApp,
    renderRecovery,
    afterFirstPaint: deps.afterFirstPaint,
    dismissSplash: deps.dismissSplash,
    reload: deps.reload,
    report: deps.report,
    setTimeout: deps.timers?.setTimeout ?? ((run, ms) => window.setTimeout(run, ms)),
    clearTimeout: deps.timers?.clearTimeout ?? ((handle) => window.clearTimeout(handle as number)),
    bootTimeoutMs: deps.bootTimeoutMs,
    navigationTimeoutMs: deps.navigationTimeoutMs,
  });
}

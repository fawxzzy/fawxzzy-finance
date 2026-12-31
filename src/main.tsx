import { initTheme } from '@fawxzzy/app-kit/theme';
import '@fawxzzy/app-kit/theme/tokens.css';
import '@fawxzzy/app-kit/layout/layout.css';
import '@fawxzzy/app-kit/menu/menu.css';
import '@fawxzzy/app-kit/fonts/fonts.css';
import './styles/brand.css';
import './styles/app.css';
import './styles/install.css';
import { createBoot, createLocalBoot } from './shell/bootstrap';
import { dismissAfterFirstPaint, dismissBootSplash } from './boot/splash';
import { mountFinance } from './boot/mount';
import { bootTimeoutFor } from './boot/start';
import { hasPendingSignIn, installGateExemptAtBoot } from './install/bypass';
import { getInstallController } from './install/installController';

const root = document.getElementById('root');
if (!root) throw new Error('Missing #root element');

initTheme();
// Design previews (?design=<name>) exist only in dev/test builds; this condition is fixed at build time, so production
// drops the module and its stylesheets and always shows the current look.
if (import.meta.env.DEV || import.meta.env.VITE_TEST_MODE === '1') {
  void import('./shell/design').then(({ initDesign }) => initDesign()).catch((error: unknown) => console.warn('[design] not applied', error));
}

// Created before the (async) boot so a beforeinstallprompt that fires early is captured; the exemption is decided
// once here, from the build flags and the first URL, never again per render.
const installController = getInstallController();
const installExempt = installGateExemptAtBoot({
  dev: import.meta.env.DEV,
  buildFlag: import.meta.env.VITE_TEST_MODE,
  search: window.location.search,
  pendingSignIn: hasPendingSignIn(window.sessionStorage),
});

// Installed or not decides whether a signed-out launch hands off to the account host (src/account/signedOutLaunch.ts).
// Read from the kit controller, the one source of install state.
void mountFinance({
  element: root,
  boot: () => createBoot({ standalone: installController.getState().standalone }),
  localBoot: createLocalBoot,
  installController,
  installExempt,
  afterFirstPaint: () => dismissAfterFirstPaint(),
  dismissSplash: () => dismissBootSplash(),
  // A sign-in return waits longer for its code exchange (src/boot/start.ts). Try again on the recovery screen reloads
  // a URL the kit already scrubbed of code/state before its first await, so a used code is never replayed.
  bootTimeoutMs: bootTimeoutFor(window.location.search),
  reload: () => window.location.reload(),
  report: (error) => console.error('[finance] start-up failed', error),
});

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  void navigator.serviceWorker.register('/sw.js');
}

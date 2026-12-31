import { applyDesign, initTheme } from '@fawxzzy/app-kit/theme';
import '@fawxzzy/app-kit/theme/tokens.css';
import '@fawxzzy/app-kit/layout/layout.css';
import '@fawxzzy/app-kit/menu/menu.css';
import '@fawxzzy/app-kit/fonts/fonts.css';
import '@fawxzzy/app-kit/themes/vault.css';
import './styles/brand.css';
import './styles/app.css';
import './styles/install.css';
import './styles/designs/vault.css';
import { createBoot, createLocalBoot } from './shell/bootstrap';
import { dismissAfterFirstPaint, dismissBootSplash } from './boot/splash';
import { mountFinance } from './boot/mount';
import { bootTimeoutFor } from './boot/start';
import { hasPendingSignIn, installGateExemptAtBoot } from './install/bypass';
import { getInstallController } from './install/installController';

const root = document.getElementById('root');
if (!root) throw new Error('Missing #root element');

initTheme();
// Vault is the one design (kit theme file + this app's overlay in src/styles/designs/vault.css). Imported statically and set
// before first paint so there is no flash of the base tokens; dark is the default mode (initTheme), Paper daylight is light.
applyDesign('vault');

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

import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { initTheme } from '@fawxzzy/app-kit/theme';
import '@fawxzzy/app-kit/theme/tokens.css';
import '@fawxzzy/app-kit/layout/layout.css';
import './styles/brand.css';
import './styles/app.css';
import './styles/install.css';
import { App } from './App';
import { createBoot } from './shell/bootstrap';
import { dismissAfterFirstPaint, dismissBootSplash } from './boot/splash';
import { hasPendingSignIn, installGateExemptAtBoot } from './install/bypass';
import { InstallGate } from './install/InstallGate';
import { getInstallController } from './install/installController';

const root = document.getElementById('root');
if (!root) throw new Error('Missing #root element');

initTheme();

// Created before the (async) boot so a beforeinstallprompt that fires early is captured; the exemption is decided
// once here, from the build flags and the first URL, never again per render.
const installController = getInstallController();
const installExempt = installGateExemptAtBoot({
  dev: import.meta.env.DEV,
  buildFlag: import.meta.env.VITE_TEST_MODE,
  search: window.location.search,
  pendingSignIn: hasPendingSignIn(window.sessionStorage),
});

void createBoot()
  .then((boot) => {
    createRoot(root).render(
      <StrictMode>
        <InstallGate controller={installController} exempt={installExempt}>
          <App store={boot.store} banner={boot.banner} trackDeviceClock={boot.trackDeviceClock} account={boot.account} accountSource={boot.accountSource} />
        </InstallGate>
      </StrictMode>,
    );
    dismissAfterFirstPaint();
  })
  .catch((error: unknown) => {
    dismissBootSplash(); // never leave the splash over an error
    throw error;
  });

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  void navigator.serviceWorker.register('/sw.js');
}

import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { initTheme } from '@fawxzzy/app-kit/theme';
import '@fawxzzy/app-kit/theme/tokens.css';
import '@fawxzzy/app-kit/layout/layout.css';
import './styles/app.css';
import { App } from './App';
import { createBoot } from './shell/bootstrap';

const root = document.getElementById('root');
if (!root) throw new Error('Missing #root element');

initTheme();

void createBoot().then((boot) => {
  createRoot(root).render(
    <StrictMode>
      <App store={boot.store} banner={boot.banner} trackDeviceClock={boot.trackDeviceClock} account={boot.account} />
    </StrictMode>,
  );
});

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  void navigator.serviceWorker.register('/sw.js');
}

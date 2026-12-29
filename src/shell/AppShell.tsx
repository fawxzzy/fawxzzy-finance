import { Suspense, useEffect, useRef, type ReactNode } from 'react';
import { initLayout } from '@fawxzzy/app-kit/layout';
import { Link, usePath } from './router';
import { NAV_TABS, findRoute } from './routes';
import { AccountLoadGate } from '../account/LoadGate';
import { PlaceholderScreen } from '../screens/PlaceholderScreen';
import { BootScreen } from '../ui/BootScreen';

/** Header, scrolling content and bottom nav, built from the shared app-kit layout classes. */
export function AppShell({ banner }: { banner?: ReactNode }) {
  const path = usePath();
  const dock = useRef<HTMLElement>(null);
  const content = useRef<HTMLElement>(null);
  const route = findRoute(path);

  useEffect(() => initLayout({ dock: dock.current }), []);

  // A new screen starts at the top.
  useEffect(() => {
    content.current?.scrollTo?.({ top: 0 });
  }, [path]);

  const Screen = route?.Screen;
  return (
    <div className="fx-app">
      <header className="fx-header">
        <h1 className="app-title">{route?.title ?? 'Not found'}</h1>
        <span className="app-name">Fawxzzy Finance</span>
      </header>
      <main className="fx-content" id="main" ref={content} tabIndex={-1}>
        {banner}
        <AccountLoadGate>
          <Suspense fallback={<BootScreen />}>
            {Screen ? <Screen /> : <PlaceholderScreen title="Page not found" text="That page does not exist." />}
          </Suspense>
        </AccountLoadGate>
        <p className="build-line">Build {__BUILD_ID__.slice(0, 8)}</p>
      </main>
      <nav className="fx-dock" ref={dock} aria-label="Main">
        {NAV_TABS.map((tab) => (
          <Link key={tab.path} to={tab.path} className="dock-link" aria-current={route?.tab === tab.path ? 'page' : undefined}>
            {tab.icon}
            <span>{tab.label}</span>
          </Link>
        ))}
      </nav>
    </div>
  );
}

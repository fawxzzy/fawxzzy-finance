import { Suspense, useEffect, useMemo, useRef, type ReactNode } from 'react';
import { initLayout } from '@fawxzzy/app-kit/layout';
import { Link, usePath } from './router';
import { MainMenu } from './MainMenu';
import { backTarget, navVariant } from './nav';
import { MENU_ITEMS, NAV_TABS, currentMenuPath, findRoute } from './routes';
import { AccountLoadGate } from '../account/LoadGate';
import { PlaceholderScreen } from '../screens/PlaceholderScreen';
import { BootScreen } from '../ui/BootScreen';
import { ChevronLeftIcon } from '../ui/icons';

/**
 * Header, scrolling content and main navigation, built from the shared app-kit layout classes.
 * Navigation is the header drop-down menu (app-kit `menu`, default) or the bottom tab bar (`?nav=tabs` / VITE_NAV=tabs).
 * Child screens (Add, Edit, Everyday spending, Accounts, Set-asides) show a back button to their section in both.
 */
export function AppShell({ banner }: { banner?: ReactNode }) {
  const path = usePath();
  const dock = useRef<HTMLElement>(null);
  const content = useRef<HTMLElement>(null);
  const route = findRoute(path);
  const variant = useMemo(() => navVariant(), []);
  const back = backTarget(route, [...NAV_TABS, ...MENU_ITEMS]);

  useEffect(() => initLayout({ dock: dock.current }), []);

  // A new screen starts at the top.
  useEffect(() => {
    content.current?.scrollTo?.({ top: 0 });
  }, [path]);

  const Screen = route?.Screen;
  return (
    <div className="fx-app" data-nav={variant}>
      <header className="fx-header app-header">
        {back ? (
          <Link to={back.to} className="btn btn-quiet back-link" aria-label={`Back to ${back.label}`}>
            <ChevronLeftIcon />
            <span className="back-label">{back.label}</span>
          </Link>
        ) : null}
        <div className="app-heading">
          <h1 className="app-title">{route?.title ?? 'Not found'}</h1>
          <span className="app-name">Fawxzzy Finance</span>
        </div>
        {variant === 'menu' ? <MainMenu current={currentMenuPath(route)} freeze={[content]} /> : null}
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
      {variant === 'tabs' ? (
        <nav className="fx-dock" ref={dock} aria-label="Main">
          {NAV_TABS.map((tab) => (
            <Link key={tab.path} to={tab.path} className="dock-link" aria-current={route?.tab === tab.path ? 'page' : undefined}>
              {tab.icon}
              <span>{tab.label}</span>
            </Link>
          ))}
        </nav>
      ) : (
        <div className="fx-safe-bleed" aria-hidden="true" />
      )}
    </div>
  );
}

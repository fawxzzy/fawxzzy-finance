import { Fragment, useEffect, useRef, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { createAppMenu, type AppMenuController } from '@fawxzzy/app-kit/menu';
import { Link } from './router';
import { MENU_ITEMS } from './routes';
import { PlusIcon } from '../ui/icons';

/**
 * Header drop-down main menu: the shared app-kit menu (`@fawxzzy/app-kit/menu`, the pattern Mazer uses), not a copy.
 * Renders the header's trailing slot (quick buttons shown while open + the three-line toggle) and portals the scrim
 * and panel to <body>, so the header's own stacking never clips them. The kit controller owns every behaviour.
 */
export function MainMenu({ current, freeze }: { current: string | null; freeze: ReadonlyArray<RefObject<HTMLElement | null>> }) {
  const toggle = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLElement>(null);
  const quick = useRef<HTMLDivElement>(null);
  const menu = useRef<AppMenuController | null>(null);

  useEffect(() => {
    if (!toggle.current || !panel.current) return undefined;
    const controller = createAppMenu({
      toggle: toggle.current,
      panel: panel.current,
      freeze: freeze.map((ref) => ref.current),
      inside: [quick.current],
    });
    menu.current = controller;
    return () => {
      controller.destroy();
      menu.current = null;
    };
    // The freeze refs are stable objects; the controller reads them once on mount.
  }, []);

  // A quick button navigates like a row: close without pulling focus back.
  const closeOnPick = () => menu.current?.close({ returnFocus: false });

  return (
    <>
      <div className="fx-menu-quick" ref={quick}>
        <Link to="/bills/new" className="fx-menu-quick-link" aria-label="Add a bill or paycheck" onClick={closeOnPick}>
          <PlusIcon />
        </Link>
      </div>
      <button ref={toggle} type="button" className="fx-menu-toggle" aria-label="Open menu">
        <span className="fx-menu-bars" aria-hidden="true">
          <span />
          <span />
          <span />
        </span>
      </button>
      {createPortal(
        <>
          <div className="fx-menu-scrim" aria-hidden="true" />
          <nav ref={panel} className="fx-menu-panel" id="main-menu" aria-label="Main">
            {MENU_ITEMS.map((item) => (
              <Fragment key={item.path}>
                {item.sepBefore ? <hr className="fx-menu-sep" /> : null}
                <Link to={item.path} className="fx-menu-item" aria-current={current === item.path ? 'page' : undefined}>
                  <span className="fx-menu-icon">{item.icon}</span>
                  <span>{item.label}</span>
                </Link>
              </Fragment>
            ))}
          </nav>
        </>,
        document.body,
      )}
    </>
  );
}

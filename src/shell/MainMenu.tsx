import { Fragment, useEffect, useRef, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { createAppMenu } from '@fawxzzy/app-kit/menu';
import { Link } from './router';
import { MENU_ITEMS } from './routes';
import { PlusIcon } from '../ui/icons';

/**
 * The panel's first row: adding is an action, so it sits above the screens, never as a header button. The visible
 * text is short so it sits on one line like the one-word screen rows (the kit panel is 216px); the accessible name
 * starts with that text and says what is added.
 */
export const ADD_ROW_LABEL = 'Add new';
export const ADD_ROW_NAME = 'Add new bill or paycheck';

/**
 * Header drop-down main menu: the shared app-kit menu (`@fawxzzy/app-kit/menu`, the pattern Mazer uses), not a copy.
 * Renders the header's trailing slot (only the three-line toggle, so opening the menu never narrows the screen title)
 * and portals the scrim and panel to <body>, so the header's own stacking never clips them. The kit controller owns
 * every behaviour.
 */
export function MainMenu({ current, freeze }: { current: string | null; freeze: ReadonlyArray<RefObject<HTMLElement | null>> }) {
  const toggle = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLElement>(null);

  useEffect(() => {
    if (!toggle.current || !panel.current) return undefined;
    const controller = createAppMenu({
      toggle: toggle.current,
      panel: panel.current,
      freeze: freeze.map((ref) => ref.current),
    });
    return () => controller.destroy();
    // The freeze refs are stable objects; the controller reads them once on mount.
  }, []);

  return (
    <>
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
            <Link to="/bills/new" className="fx-menu-item fx-menu-add" aria-label={ADD_ROW_NAME}>
              <span className="fx-menu-icon">
                <PlusIcon />
              </span>
              <span>{ADD_ROW_LABEL}</span>
            </Link>
            <hr className="fx-menu-sep" />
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

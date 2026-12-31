// One test per screen kind, plus the anatomy every kind shares.
import { readFileSync } from 'node:fs';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FINANCE_INSTALL_CONFIG } from './config';
import { INSTALLED_LEAD, INSTALL_SCREEN_LEADS, INSTALL_STEPS_BY_KIND } from './copy';
import { InstallScreen } from './InstallScreen';
import { INSTALL_SCREEN_KINDS, type InstallScreenKind } from './resolveScreenKind';

afterEach(cleanup);

const STEP_COUNT: Record<InstallScreenKind, number> = {
  installed: 0,
  'ios-inapp': 2,
  'ios-safari': 3,
  unsupported: 0,
  prompt: 0,
  desktop: 3,
  'desktop-safari': 3,
  manual: 3,
};

function steps() {
  const list = screen.queryByTestId('install-steps');
  return list ? within(list).getAllByRole('listitem') : [];
}

describe('InstallScreen: one per kind', () => {
  it('installed: status screen, no steps, no dock, no legal row', () => {
    render(<InstallScreen kind="installed" />);
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Finance is installed');
    expect(screen.getByText(INSTALLED_LEAD)).toBeTruthy();
    expect(screen.getByTestId('install-installed').getAttribute('data-install-kind')).toBe('installed');
    expect(screen.queryByTestId('auth-dock')).toBeNull();
    expect(screen.queryByTestId('auth-legal-row')).toBeNull();
    expect(steps()).toHaveLength(0);
  });

  it('ios-safari: three steps with the Share and Add icons, no dock', () => {
    render(<InstallScreen kind="ios-safari" />);
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Install Finance');
    expect(screen.getByText(INSTALL_SCREEN_LEADS['ios-safari'])).toBeTruthy();
    expect(steps()).toHaveLength(3);
    expect(screen.getAllByRole('img', { name: 'Share' })).toHaveLength(1);
    expect(screen.queryByTestId('auth-dock')).toBeNull();
  });

  it('ios-inapp: two steps and a Copy link dock that copies', () => {
    const onCopy = vi.fn();
    render(<InstallScreen kind="ios-inapp" onCopy={onCopy} />);
    expect(steps()).toHaveLength(2);
    expect(screen.getByRole('img', { name: 'More' })).toBeTruthy();
    const dock = screen.getByRole('button', { name: 'Copy link' });
    fireEvent.click(dock);
    expect(onCopy).toHaveBeenCalledOnce();
  });

  it('unsupported: lead only, no steps, no dock', () => {
    render(<InstallScreen kind="unsupported" />);
    expect(screen.getByText(INSTALL_SCREEN_LEADS.unsupported)).toBeTruthy();
    expect(steps()).toHaveLength(0);
    expect(screen.queryByTestId('auth-dock')).toBeNull();
  });

  it('prompt: Install dock calls onInstall; busy disables it', () => {
    const onInstall = vi.fn();
    const { rerender } = render(<InstallScreen kind="prompt" onInstall={onInstall} />);
    fireEvent.click(screen.getByRole('button', { name: 'Install' }));
    expect(onInstall).toHaveBeenCalledOnce();
    expect(steps()).toHaveLength(0);
    rerender(<InstallScreen kind="prompt" onInstall={onInstall} isPrompting />);
    const dock = screen.getByTestId('auth-dock') as HTMLButtonElement;
    expect(dock.disabled).toBe(true);
    expect(dock.getAttribute('aria-busy')).toBe('true');
  });

  it('desktop: computer steps, no dock, no phone words', () => {
    render(<InstallScreen kind="desktop" />);
    expect(steps()).toHaveLength(3);
    expect(screen.getByText(INSTALL_SCREEN_LEADS.desktop)).toBeTruthy();
    expect(screen.queryByTestId('auth-dock')).toBeNull();
    expect(document.body.textContent).not.toMatch(/home screen|\bTap\b/);
  });

  it('desktop-safari: Copy link dock shows Link copied after copying', () => {
    const { rerender } = render(<InstallScreen kind="desktop-safari" />);
    expect(steps()).toHaveLength(3);
    expect(screen.getByRole('button', { name: 'Copy link' })).toBeTruthy();
    rerender(<InstallScreen kind="desktop-safari" copyState="copied" />);
    expect(screen.getByRole('button', { name: 'Link copied' })).toBeTruthy();
  });

  it('manual: menu steps, no dock', () => {
    render(<InstallScreen kind="manual" />);
    expect(steps()).toHaveLength(3);
    expect(screen.getByRole('img', { name: 'Menu' })).toBeTruthy();
    expect(screen.queryByTestId('auth-dock')).toBeNull();
  });
});

describe('InstallScreen: shared anatomy and config', () => {
  const installKinds = INSTALL_SCREEN_KINDS.filter((kind) => kind !== 'installed');

  it('covers every kind and the step counts match the copy', () => {
    for (const kind of INSTALL_SCREEN_KINDS) {
      expect(STEP_COUNT[kind]).toBe(INSTALL_STEPS_BY_KIND[kind]?.length ?? 0);
    }
  });

  it.each(installKinds)('%s: app icon, kicker, title, lead, one legal row, at most ONE dock button, no error text', (kind) => {
    const { container } = render(<InstallScreen kind={kind} copyState="error" />);
    const icon = screen.getByTestId('auth-app-icon') as HTMLImageElement;
    expect(icon.getAttribute('src')).toBe(FINANCE_INSTALL_CONFIG.logoPath);
    expect(container.querySelector('.fx-kick')?.textContent).toBe('Fawxzzy Finance');
    expect(screen.getAllByTestId('auth-legal-row')).toHaveLength(1);
    const links = within(screen.getByTestId('auth-legal-row')).getAllByRole('link');
    expect(links.map((a) => a.getAttribute('href'))).toEqual(['https://account.fawxzzy.com/privacy', 'https://account.fawxzzy.com/terms']);
    expect(screen.queryAllByRole('button').length).toBeLessThanOrEqual(1);
    // The dock never carries an error: copyState "error" changes nothing on screen (no red text, no alert).
    expect(screen.queryByRole('alert')).toBeNull();
    expect(container.textContent).not.toMatch(/error|unavailable|failed/i);
    expect(screen.getByTestId('install-shell').getAttribute('data-install-kind')).toBe(kind);
  });

  it('the theme is injected from the config, not hard-coded in the renderer', () => {
    render(<InstallScreen kind="manual" config={{ ...FINANCE_INSTALL_CONFIG, appName: 'Other', kicker: 'Other App', logoPath: '/other.png', theme: { ...FINANCE_INSTALL_CONFIG.theme, accent: '1 2 3' } }} />);
    const shell = screen.getByTestId('install-shell');
    expect(shell.style.getPropertyValue('--fx-ac')).toBe('1 2 3');
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Install Other');
    expect(screen.getByTestId('auth-app-icon').getAttribute('src')).toBe('/other.png');
  });

  it('Finance tokens: base, lime and text from the config (icon v2 palette)', () => {
    render(<InstallScreen kind="manual" />);
    const shell = screen.getByTestId('install-shell');
    expect(shell.style.getPropertyValue('--fx-base')).toBe('#101010');
    expect(shell.style.getPropertyValue('--fx-ac')).toBe('179 237 55');
    expect(shell.getAttribute('data-auth-product')).toBe('finance');
  });
});

describe('touch targets (CSS contract; the rendered 44px check is scripts/install-proof.mjs)', () => {
  const css = readFileSync('src/styles/install.css', 'utf8');
  const rule = (selector: string): string => css.split('}').find((block) => block.trim().startsWith(selector)) ?? '';

  it('legal links and the dock are at least 44px tall', () => {
    expect(rule('.fx-auth .fx-legal a')).toMatch(/min-height:\s*44px/);
    expect(rule('.fx-auth .fx-legal a')).toMatch(/min-width:\s*44px/);
    expect(Number(/height:\s*(\d+)px/.exec(rule('.fx-auth .fx-auth-dock {'))?.[1])).toBeGreaterThanOrEqual(44);
  });

  it('sits on the kit tokens: kit font, and every injected colour falls back to a kit token', () => {
    // The root rule follows the header comment, so read it by regex rather than the block helper.
    const root = /\n\.fx-auth \{([^}]*)\}/.exec(css)?.[1] ?? '';
    expect(root).toMatch(/font-family:\s*var\(--fx-font-sans\)/);
    expect(root).toMatch(/var\(--fx-base, rgb\(var\(--fx-canvas\)\)\)/);
    expect(css).not.toMatch(/Segoe UI/);
    expect(css).not.toMatch(/var\(--fx-ac\)/);
    expect(css).not.toMatch(/var\(--fx-(base|primary|on-primary)\)/);
  });
});

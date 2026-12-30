import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { BootRecovery } from '../boot/BootRecovery';
import { APP_LOGO_SRC, APP_LOGO_SRCSET } from './appLogo';
import { BootScreen } from './BootScreen';

afterEach(cleanup);

describe('BootScreen', () => {
  it('is a status region named Loading with the logo hidden from screen readers', () => {
    render(<BootScreen />);
    const status = screen.getByRole('status', { name: 'Loading' });
    expect(status.className).toContain('boot-screen--screen');
    const logo = status.querySelector('img');
    expect(logo?.getAttribute('src')).toBe('/icon-192.png'); // precached, so it also shows offline
    expect(logo?.getAttribute('alt')).toBe('');
    // 96 css px at dpr 3 = 288 px: the precached 288 rendition is offered so the logo is never upscaled (failure 12)
    // and still shows offline (failure 18: the old 4x icon-384 entry was not precached).
    expect(logo?.getAttribute('srcset')).toBe('/icon-192.png 2x, /icon-288.png 3x');
  });

  it('the boot recovery screen uses the same logo source and srcSet (no upscaled icon-192 on dpr 3)', () => {
    render(<BootRecovery reason="slow" onRetry={() => {}} onContinue={() => {}} />);
    const logo = screen.getByRole('alert').querySelector('img');
    expect(logo?.getAttribute('src')).toBe(APP_LOGO_SRC);
    expect(logo?.getAttribute('srcset')).toBe(APP_LOGO_SRCSET);
  });

  it('shows icon v2 as-is: no circle mask over its own rounded tile, and a lime (not mint) glow', () => {
    const css = readFileSync(join(__dirname, '../styles/boot.css'), 'utf8');
    expect(css).not.toMatch(/mask-image/);
    expect(css).toContain('189, 248, 60');
    expect(css).not.toContain('128, 248, 200');
  });

  it('has a compact inline form with optional visible text', () => {
    render(<BootScreen variant="inline" text="Opening your bills…" />);
    const status = screen.getByRole('status', { name: 'Loading' });
    expect(status.className).toContain('boot-screen--inline');
    expect(status.textContent).toBe('Opening your bills…');
  });

  it('shows no text when none is given', () => {
    render(<BootScreen />);
    expect(screen.getByRole('status').textContent).toBe('');
  });
});

describe('loading placeholders', () => {
  it('every screen that waits for its data shows the BootScreen, not a bare paragraph', () => {
    const dir = join(__dirname, '../screens');
    const loading = readdirSync(dir)
      .filter((f) => f.endsWith('.tsx') && !f.endsWith('.test.tsx'))
      .map((f) => ({ f, src: readFileSync(join(dir, f), 'utf8') }))
      .filter(({ src }) => src.includes("status === 'loading'"));
    expect(loading.length).toBeGreaterThanOrEqual(9);
    for (const { f, src } of loading) {
      expect(src, f).toMatch(/status === 'loading'\) return <BootScreen /);
      expect(src, f).not.toMatch(/>\s*(Loading|Opening your bills)[^<]*<\/p>/);
    }
  });
});

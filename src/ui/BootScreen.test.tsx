import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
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

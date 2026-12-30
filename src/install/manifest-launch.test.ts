// The installed-launch fields of the web app manifest (icons and colours are covered in scripts/brand-assets.test.mjs).
// Same identity and display fallback as Mazer and Fitness: a stable id, start and scope at the root, standalone first.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { isAppShellNavigation } from '../sw-navigation';

const manifest = JSON.parse(readFileSync(resolve(__dirname, '../../public/manifest.webmanifest'), 'utf8')) as Record<string, unknown>;

describe('manifest: installed launch', () => {
  it('has a stable id, start_url and scope at the root, standalone display with a minimal-ui fallback', () => {
    expect(manifest.id).toBe('/');
    expect(manifest.start_url).toBe('/');
    expect(manifest.scope).toBe('/');
    expect(manifest.display).toBe('standalone');
    expect(manifest.display_override).toEqual(['standalone', 'minimal-ui']);
  });

  it('the start URL and the sign-in return (/?code&state) are both answered by the service worker app shell', () => {
    expect(isAppShellNavigation(String(manifest.start_url))).toBe(true);
    expect(isAppShellNavigation('/?code=fake-code.with.dots&state=abc')).toBe(true);
    expect(isAppShellNavigation('/?error=access_denied&state=abc')).toBe(true);
  });
});

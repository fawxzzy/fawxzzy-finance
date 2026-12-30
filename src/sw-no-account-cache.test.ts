// The service worker must never keep account data: it precaches the built static files and answers page navigations
// with the app shell, nothing else. A runtime cache of API responses would show one account's rows to the next.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (path: string): string => readFileSync(new URL(path, import.meta.url), 'utf8');

describe('no account data in any browser cache', () => {
  const sw = read('./sw.ts');
  const vite = read('../vite.config.ts');

  it('the worker registers only the precache and the navigation shell: no fetch handler, no runtime caching, no cache writes', () => {
    expect([...sw.matchAll(/registerRoute\(([^;]*)\);/g)].map((m) => m[1]?.trim().slice(0, 14))).toEqual(['new Navigation']);
    expect(sw).not.toMatch(/addEventListener\(\s*['"]fetch['"]/);
    expect(sw).not.toMatch(/caches\.(open|put)|cache\.(put|add)|StaleWhileRevalidate|CacheFirst|NetworkFirst|workbox-strategies/);
  });

  it('the build precaches static asset types only, with no runtime caching rules and no API origin', () => {
    expect(vite).toMatch(/globPatterns:\s*\['\*\*\/\*\.\{js,css,html,svg,png,webmanifest\}'\]/);
    expect(vite).not.toMatch(/runtimeCaching|supabase|rest\/v1/);
  });

  it('the signed-in data path never touches IndexedDB or Cache Storage', () => {
    for (const file of ['./account/boot.ts', './account/remote.ts', './data/supabase-repository.ts', './account/sync-status.ts']) {
      expect(read(file), file).not.toMatch(/indexedDB|IndexedDbRepository|createIndexedDbRepository|caches\./);
    }
  });
});

import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { DESIGN_NAMES, STRUCTURAL_TOKENS } from '@fawxzzy/app-kit/theme';
import { describe, expect, it, vi } from 'vitest';
import { DESIGN_LOADERS, DESIGN_STORAGE_KEY, initDesign, previewDefault, resolveDesign, type DesignStore } from './design';

function memoryStore(initial: Record<string, string> = {}): DesignStore & { data: Record<string, string> } {
  const data = { ...initial };
  return {
    data,
    getItem: (key) => (key in data ? data[key]! : null),
    setItem: (key, value) => {
      data[key] = value;
    },
    removeItem: (key) => {
      delete data[key];
    },
  };
}
const fakeRoot = () => ({ setAttribute: vi.fn(), removeAttribute: vi.fn() });
const noLoaders = () => Object.fromEntries(DESIGN_NAMES.map((name) => [name, vi.fn(async () => undefined)])) as unknown as typeof DESIGN_LOADERS;

describe('design param', () => {
  it('is off without ?design= and an empty session: no attribute, no stylesheet', async () => {
    const root = fakeRoot();
    const loaders = noLoaders();
    expect(resolveDesign('?test=1&today=2026-12-15', memoryStore(), null)).toBeNull();
    expect(await initDesign({ search: '?test=1', store: memoryStore(), root, loaders, fallback: null })).toBeNull();
    expect(root.setAttribute).not.toHaveBeenCalled();
    for (const name of DESIGN_NAMES) expect(loaders[name]).not.toHaveBeenCalled();
  });

  it('picks a design from the URL, remembers it for the session and loads only that one', async () => {
    const store = memoryStore();
    const root = fakeRoot();
    const loaders = noLoaders();
    expect(await initDesign({ search: '?design=vault', store, root, loaders, fallback: null })).toBe('vault');
    expect(store.data[DESIGN_STORAGE_KEY]).toBe('vault');
    expect(root.setAttribute).toHaveBeenCalledWith('data-fx-design', 'vault');
    expect(loaders.vault).toHaveBeenCalledTimes(1);
    expect(resolveDesign('', store, null)).toBe('vault'); // next screen, no param
  });

  it('?design=default or an unknown name clears the pick and shows the current look', () => {
    const store = memoryStore({ [DESIGN_STORAGE_KEY]: 'vault' });
    expect(resolveDesign('?design=default', store, null)).toBeNull();
    expect(store.data[DESIGN_STORAGE_KEY]).toBeUndefined();
    store.data[DESIGN_STORAGE_KEY] = 'vault';
    expect(resolveDesign('?design=neon', store, null)).toBeNull();
    expect(resolveDesign('', memoryStore({ [DESIGN_STORAGE_KEY]: 'neon' }), null)).toBeNull();
  });

  it('a preview default (VITE_DESIGN_DEFAULT) shows with no param, and ?design=default still reaches the current look', async () => {
    expect(previewDefault('vault')).toBe('vault');
    expect(previewDefault('neon')).toBeNull();
    expect(previewDefault(undefined)).toBeNull();
    const store = memoryStore();
    const root = fakeRoot();
    const loaders = noLoaders();
    expect(await initDesign({ search: '?test=1', store, root, loaders, fallback: 'vault' })).toBe('vault');
    expect(loaders.vault).toHaveBeenCalledTimes(1);
    expect(resolveDesign('?design=default', store, 'vault')).toBeNull();
    expect(store.data[DESIGN_STORAGE_KEY]).toBe('default'); // remembered, so the next screen stays on the current look
    expect(resolveDesign('', store, 'vault')).toBeNull();
    expect(resolveDesign('?design=vault', store, 'vault')).toBe('vault');
    expect(resolveDesign('', store, 'vault')).toBe('vault');
  });

  it('still follows the URL when storage throws', () => {
    const broken: DesignStore = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('blocked');
      },
      removeItem: () => {
        throw new Error('blocked');
      },
    };
    expect(resolveDesign('?design=vault', broken, null)).toBe('vault');
    expect(resolveDesign('', broken, null)).toBeNull();
    expect(resolveDesign('', broken, 'vault')).toBe('vault');
  });

  it('has one loader and one overlay file per kit design', () => {
    expect(Object.keys(DESIGN_LOADERS).sort()).toEqual([...DESIGN_NAMES].sort());
    const overlays = readdirSync(resolve(process.cwd(), 'src/styles/designs')).map((file) => file.replace(/\.css$/, ''));
    expect(overlays.sort()).toEqual([...DESIGN_NAMES].sort());
  });
});

// ---- default look: the tokenized CSS reads only tokens that exist, and the listed blockers hold no literals ----
const cssFiles = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? cssFiles(path) : path.endsWith('.css') ? [path] : [];
  });
const strip = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, '');
const kitCss = ['theme/tokens.css', 'layout/layout.css', 'menu/menu.css', 'fonts/fonts.css'].map((file) =>
  strip(readFileSync(resolve(process.cwd(), 'node_modules/@fawxzzy/app-kit/dist', file), 'utf8')),
);
const appCss = cssFiles(resolve(process.cwd(), 'src')).map((file) => ({ file, css: strip(readFileSync(file, 'utf8')) }));

describe('default look', () => {
  it('every var(--fx-*) Finance reads is declared by the kit or Finance', () => {
    const declared = new Set([...kitCss, ...appCss.map((entry) => entry.css)].flatMap((css) => [...css.matchAll(/(--fx-[a-z0-9-]+)\s*:/g)].map((match) => match[1]!)));
    const missing = appCss.flatMap(({ file, css }) =>
      [...css.matchAll(/var\(\s*(--fx-[a-z0-9-]+)\s*\)/g)].map((match) => match[1]!).filter((token) => !declared.has(token)).map((token) => `${file}: ${token}`),
    );
    expect([...new Set(missing)]).toEqual([]);
  });

  it('the kit (installed tarball) declares every structural token on :root', () => {
    const root = kitCss.map((css) => css.slice(css.indexOf(':root {'), css.indexOf('}', css.indexOf(':root {')))).join('\n');
    expect(STRUCTURAL_TOKENS.filter((token) => !root.includes(`--fx-${token}:`))).toEqual([]);
  });

  it('the themed surfaces carry no hard-coded radius, easing, press or scrim literals', () => {
    const banned: Array<[string, RegExp]> = [
      ['px radius', /border-radius:[^;]*\d+px/],
      ['bare ease keyword', /(?:transition|animation):[^;]*\b(?:ease|ease-out|ease-in-out)\s*(?:[,;]|$)/m],
      ['cubic-bezier literal', /cubic-bezier\(/],
      ['press scale literal', /scale\(0\.97\)/],
      ['row background literal', /--fin-row-bg/],
      ['unknown text token', /--fx-text-body/],
      ['px tone bar', /border-left:\s*\d+px/],
      ['px font size', /font-size:\s*\d+px/],
    ];
    const themed = appCss.filter(({ file }) => /[\\/](styles[\\/]app\.css|screens[\\/](calendar|edit|summary|settings|bills|accounts|setasides|spending)[\\/][^\\/]+\.css)$/.test(file));
    expect(themed.length).toBe(9);
    const hits = themed.flatMap(({ file, css }) => banned.filter(([, re]) => re.test(css)).map(([label]) => `${file}: ${label}`));
    expect(hits).toEqual([]);
  });
});

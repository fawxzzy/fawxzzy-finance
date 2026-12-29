import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { buildIdPlugin, resolveBuildId, versionFile, writeVersionFile } from './build-id';

const SHA = 'a'.repeat(40);
const OTHER = 'b'.repeat(40);
const NOW = new Date('2026-12-29T12:00:00.000Z');
const dirs: string[] = [];

afterEach(() => {
  while (dirs.length) rmSync(dirs.pop() as string, { recursive: true, force: true });
});

describe('resolveBuildId', () => {
  it('prefers the Vercel sha', () => {
    expect(resolveBuildId({ VERCEL_GIT_COMMIT_SHA: SHA, GITHUB_SHA: OTHER })).toBe(SHA);
  });
  it('falls back to the GitHub sha', () => {
    expect(resolveBuildId({ GITHUB_SHA: OTHER })).toBe(OTHER);
  });
  it('falls back to dev, also for empty values', () => {
    expect(resolveBuildId({})).toBe('dev');
    expect(resolveBuildId({ VERCEL_GIT_COMMIT_SHA: '', GITHUB_SHA: '' })).toBe('dev');
  });
});

describe('version file', () => {
  it('serialises buildId and builtAt', () => {
    expect(JSON.parse(versionFile(SHA, NOW))).toEqual({ buildId: SHA, builtAt: NOW.toISOString() });
  });
  it('writes app-version.json into the output dir', () => {
    const dir = join(mkdtempSync(join(tmpdir(), 'bid-')), 'out');
    dirs.push(dir);
    writeVersionFile(dir, SHA, NOW);
    const parsed = JSON.parse(readFileSync(join(dir, 'app-version.json'), 'utf8'));
    expect(parsed).toEqual({ buildId: SHA, builtAt: NOW.toISOString() });
  });
});

describe('buildIdPlugin', () => {
  it('writes the file into the resolved outDir on closeBundle', () => {
    const dir = join(mkdtempSync(join(tmpdir(), 'bid-')), 'dist');
    dirs.push(dir);
    const plugin = buildIdPlugin(SHA) as unknown as {
      configResolved(c: { build: { outDir: string } }): void;
      closeBundle(): void;
    };
    plugin.configResolved({ build: { outDir: dir } });
    plugin.closeBundle();
    expect(JSON.parse(readFileSync(join(dir, 'app-version.json'), 'utf8')).buildId).toBe(SHA);
  });
});

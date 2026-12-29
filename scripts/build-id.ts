import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Plugin } from 'vite';

export type Env = Record<string, string | undefined>;

export function resolveBuildId(env: Env): string {
  return env.VERCEL_GIT_COMMIT_SHA || env.GITHUB_SHA || 'dev';
}

export function versionFile(buildId: string, now: Date): string {
  return `${JSON.stringify({ buildId, builtAt: now.toISOString() })}\n`;
}

export function writeVersionFile(dir: string, buildId: string, now: Date): void {
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'app-version.json'), versionFile(buildId, now));
}

export function buildIdPlugin(buildId: string): Plugin {
  let outDir = 'dist';
  return {
    name: 'fawxzzy-build-id',
    apply: 'build',
    configResolved(config) {
      outDir = config.build.outDir;
    },
    closeBundle() {
      writeVersionFile(outDir, buildId, new Date());
    },
  };
}

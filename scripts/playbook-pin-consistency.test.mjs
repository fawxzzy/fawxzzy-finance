// The Playbook release pin lives in the vendored runtime and in every workflow that installs or runs it; they must agree.
//   runtime    DEFAULT_PLAYBOOK_VERSION + DEFAULT_OFFICIAL_FALLBACK_SHA256 (the URL is derived from the version)
//   workflows  env PLAYBOOK_OFFICIAL_FALLBACK_SPEC + PLAYBOOK_OFFICIAL_FALLBACK_SHA256, in every workflow file that carries them
// A pin changed in only one place makes local verify and CI validate different Playbook builds.
// This test holds no pin literal, so a re-pin never edits it. PLAYBOOK_PIN_ROOT points it at another checkout (mutation proof on a scratch copy).
// COPIERS: per repo, change only the two paths below.
const RUNTIME_PATH = 'scripts/playbook-runtime.mjs';
const WORKFLOW_DIR = '.github/workflows';

import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = process.env.PLAYBOOK_PIN_ROOT ?? path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// Read the constants in a child node process: vite-node cannot load a file outside the project root (the scratch copy of a mutation proof).
const runtime = JSON.parse(
  execFileSync(process.execPath, ['--input-type=module', '-e', `import(process.argv[1]).then((m) => console.log(JSON.stringify(m)))`, pathToFileURL(path.join(root, RUNTIME_PATH)).href], { encoding: 'utf8' }),
);

// Every workflow file that carries a pin env line or mentions the runtime script.
const workflows = readdirSync(path.join(root, WORKFLOW_DIR))
  .filter((name) => /\.ya?ml$/.test(name))
  .sort()
  .map((name) => ({ name: `${WORKFLOW_DIR}/${name}`, lines: readFileSync(path.join(root, WORKFLOW_DIR, name), 'utf8').split(/\r?\n/) }))
  .filter(({ lines }) => lines.some((line) => /PLAYBOOK_OFFICIAL_FALLBACK_(SPEC|SHA256)|playbook-runtime\.mjs/.test(line)));

// Every `NAME: value` env line across the kept workflow files, with file and line number.
const pinLines = (envName) =>
  workflows.flatMap(({ name, lines }) =>
    lines.flatMap((text, index) => {
      const match = text.match(new RegExp(String.raw`^\s+${envName}:\s*(\S+)\s*$`));
      return match ? [{ file: `${name}:${index + 1}`, value: match[1] }] : [];
    }),
  );

function assertAllEqual(envName, expected, source) {
  const found = pinLines(envName);
  expect(found.length, `no workflow under ${WORKFLOW_DIR} carries ${envName} (${RUNTIME_PATH} ${source} = ${expected}); the pin check would pass vacuously`).toBeGreaterThan(0);
  for (const { file, value } of found) {
    expect(value, `${file} ${envName} = ${value} but ${RUNTIME_PATH} ${source} = ${expected}`).toBe(expected);
  }
}

describe('Playbook pin: the runtime script and every CI workflow agree', () => {
  it('every workflow fallback URL equals the URL derived from the runtime version', () => {
    assertAllEqual('PLAYBOOK_OFFICIAL_FALLBACK_SPEC', runtime.DEFAULT_OFFICIAL_FALLBACK_SPEC, `DEFAULT_PLAYBOOK_VERSION (${runtime.DEFAULT_PLAYBOOK_VERSION})`);
  });

  it('every workflow fallback URL carries the runtime version in both the tag and the file name', () => {
    const version = runtime.DEFAULT_PLAYBOOK_VERSION;
    for (const { file, value } of pinLines('PLAYBOOK_OFFICIAL_FALLBACK_SPEC')) {
      const [, tagVersion, fileVersion] = value.match(/\/download\/v([^/]+)\/playbook-cli-(.+)\.tgz$/) ?? [];
      expect(tagVersion, `${file} URL tag version = ${tagVersion} but ${RUNTIME_PATH} DEFAULT_PLAYBOOK_VERSION = ${version}`).toBe(version);
      expect(fileVersion, `${file} URL file version = ${fileVersion} but ${RUNTIME_PATH} DEFAULT_PLAYBOOK_VERSION = ${version}`).toBe(version);
    }
  });

  it('every workflow fallback sha256 equals the runtime DEFAULT_OFFICIAL_FALLBACK_SHA256', () => {
    expect(runtime.DEFAULT_OFFICIAL_FALLBACK_SHA256).toMatch(/^[0-9a-f]{64}$/);
    assertAllEqual('PLAYBOOK_OFFICIAL_FALLBACK_SHA256', runtime.DEFAULT_OFFICIAL_FALLBACK_SHA256, 'DEFAULT_OFFICIAL_FALLBACK_SHA256');
  });
});

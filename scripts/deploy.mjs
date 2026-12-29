#!/usr/bin/env node
// Prints (never runs) the deploy sequence for a commit sha.
import { pathToFileURL } from 'node:url';

const SHA_RE = /^[0-9a-f]{40}$/;
export const SCOPE = 'fawxzzy';
export const DOMAIN = 'finance.fawxzzy.com';

export function deploySteps(sha) {
  if (!SHA_RE.test(sha ?? '')) {
    throw new Error('Expected a full 40-character lowercase hex commit sha.');
  }
  return [
    `vercel deploy --prod --skip-domain --yes --scope ${SCOPE} --build-env VERCEL_GIT_COMMIT_SHA=${sha}`,
    `probe: GET <url>/app-version.json and require buildId === ${sha}`,
    `vercel alias set <url> ${DOMAIN} --scope ${SCOPE}`,
    `rollback: vercel alias set <previous-url> ${DOMAIN} --scope ${SCOPE}`,
  ];
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    console.log(deploySteps(process.argv[2]).map((s, i) => `${i + 1}. ${s}`).join('\n'));
  } catch (e) {
    console.error(e.message);
    process.exit(1);
  }
}

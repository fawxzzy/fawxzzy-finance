# 2026-12-29 Finance deploy prep

- WHAT: `vercel.json` pins framework vite, build command, `dist` output and `npm ci` install; `engines.node` set to `22.x`; `scripts/deploy.mjs` prints the deploy sequence for a sha; `docs/DEPLOY.md`.
- WHY: The Vercel project was created via CLI with preset "Other" (output `public`), which would not serve the Vite build.
- Rule: the deploy script only prints commands; unaliased deploy, `app-version.json` buildId probe, then alias. (Superseded by the build-id note.)
- Node: was `>=22`, now `22.x`; `.nvmrc` and CI already use 22, so no mismatch.
- Status: no deploy performed.

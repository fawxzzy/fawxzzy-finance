# Deploy

Vercel project `fawxzzy-finance` (scope `fawxzzy`) was created by CLI with preset "Other". `vercel.json` pins the Vite settings (framework, build, output `dist`, `npm ci` install). Git auto-deploys are off; deploys are manual and aliased only after a probe.

Node: `engines.node` is `22.x`, matching `.nvmrc` and CI (Node 22).

## Sequence for a commit sha

`node scripts/deploy.mjs <40-char-sha>` prints these steps; it runs nothing.

1. `vercel deploy --prod --skip-domain --yes --scope fawxzzy --build-env VERCEL_GIT_COMMIT_SHA=<sha>`
2. Probe `<url>/app-version.json` (static file written by the Vite build; the build reads `VERCEL_GIT_COMMIT_SHA` from `--build-env`); `buildId` must equal `<sha>`.
3. `vercel alias set <url> finance.fawxzzy.com --scope fawxzzy`
4. Rollback: `vercel alias set <previous-url> finance.fawxzzy.com --scope fawxzzy`

Deploy only a sha whose CI is green on main.

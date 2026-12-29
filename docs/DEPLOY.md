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

## Account sync go-live (home session)
Sign-in and per-account data turn on only when a build carries BOTH `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` (`src/account/config.ts`); without them the build stays local-only (IndexedDB), which is what CI, previews and emulation builds use. With this PR on main the next deploy carries the sign-in UI.

Already done (do not repeat): the base schema and the set-aside migration are live. Still to confirm before relying on sign-in in production: that Vercel Production has both env values, and that the OAuth redirect list for client `0b4c11cc-5445-40ec-a9ed-33d5a6c4e28e` includes the production redirect (not verified from this repo). `VITE_OAUTH_CLIENT_ID` and `VITE_OAUTH_REDIRECT_URI` are optional (defaults: that public PKCE client and `https://finance.fawxzzy.com/`).

Remaining: deploy with the sequence above once this PR is on main, then one real sign-in and one real-phone check (not done by any agent).

Testers: a `finance.testers` row has no production effect (the production bundle has no test mode; see `docs/DATABASE.md` "Testers"). Testers use a `VITE_TEST_MODE=1` build or the dev server.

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
Sign-in and per-account data turn on only when a build carries BOTH `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` (`src/account/config.ts`); without them the build stays local-only (IndexedDB), which is what CI, previews and emulation builds use. This PR adds the data layer only; the sign-in wiring that reads these values ships in the next PR, so setting them earlier changes nothing.

Already done (do not repeat): the base schema `finance` is live and exposed through the Data API (applied 2026-12-29; see `docs/DATABASE.md` "Live state").

Steps, in order:
1. Database: apply ONLY `supabase/migrations/*_finance_set_aside_from_account.sql` (sha256 `a2f03ded8b091b276ac271f31bfef70e5414071a9c3814ace061685933025508`) after its read-only preflight, then read back. Exact queries and the rollback (sha256 `d6926cb338ca875cd4501ff4b581cf1eb18eda1232f942c4c0e0949081c84030`): `docs/DATABASE.md` "Pending apply".
2. Vercel project `fawxzzy-finance`, Production environment: set `VITE_SUPABASE_URL` (the shared project's `https://<ref>.supabase.co` origin, no path) and `VITE_SUPABASE_ANON_KEY` (the shared project's public anon key, the same one Fitness uses). They are build-time values: the next deploy picks them up. `VITE_OAUTH_CLIENT_ID` and `VITE_OAUTH_REDIRECT_URI` are optional and need no value (defaults: the public PKCE client `0b4c11cc-5445-40ec-a9ed-33d5a6c4e28e` and `https://finance.fawxzzy.com/`).
3. Read back on account.fawxzzy.com's OAuth client `0b4c11cc-5445-40ec-a9ed-33d5a6c4e28e`: its redirect list contains exactly `https://finance.fawxzzy.com/`.
4. Deploy with the sequence above once the sign-in PR is on main.

Testers: a `finance.testers` row has no production effect (the production bundle has no test mode; see `docs/DATABASE.md` "Testers"). Testers use a `VITE_TEST_MODE=1` build or the dev server.

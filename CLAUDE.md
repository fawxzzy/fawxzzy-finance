# CLAUDE.md

Fawxzzy Finance: a bills app (Vite 7, React 19, strict TypeScript, Node 22).

## Commands
- `npm ci`, `npm run dev`, `npm run typecheck`, `npm test`, `npm run build`
- `npm run privacy:check`, `npm run verify` (Playbook), `npm run icons`

## Layout
- `src/data/` repository interface (memory + IndexedDB, no Supabase), `src/shell/` router/store/clock, `src/screens/` one file per tab (all built: Cycle, Calendar, Summary, Settings, Bills, Edit, Accounts, Set-asides, Spending; `PlaceholderScreen` is only the page-not-found view), `src/ui/` shared pieces (including `BillIcon` and the bill badge), `src/testmode/` test mode, `src/styles/app.css`. Theme, layout, menu and the Vault design (dark default, Paper daylight light) come from `@fawxzzy/app-kit` (pinned in `package.json`: a release tag, or a reviewed kit commit sha until its next tag), not copies; `src/styles/designs/vault.css` is the app-only overlay, applied in `src/main.tsx`.
- `src/install/` install screen, resolver, gate (config-only variant of Fitness/Mazer; `@fawxzzy/app-kit` controller is the only source of install state; `?test=1`/`installBypass` exempt only dev/test builds), `src/styles/install.css`; `scripts/install-proof.mjs` captures all eight kinds (emulation, run against `npm run dev`).
- `src/account/` sign-in (PKCE), load gate, local-data import, reachability, sync status (`sync-status.ts`); test mode has account states (`?test=1&account=<state>`, `src/testmode/account-states.ts`); `scripts/fake-account-server.mjs` + `scripts/signin-proof.mjs` emulate the account (test tooling only). `src/account/signedOutLaunch.ts`: a signed-out installed launch hands off to the account sign-in page (Mazer's rule, kit `account.signIn()`).
- `src/boot/` boot watchdog, mount with `onUncaughtError`, recovery screen (never an empty `#root`); `scripts/standalone-proof.mjs` emulates the home-screen launch (WebKit iPhone, standalone; `--live` stops at the real login page).
- `src/domain/` pure logic and types (contract: `docs/DOMAIN-RULES.md`), `src/sw.ts` service worker, `scripts/` tooling, `docs/` spec, rules, notes.

## Rules
- No real personal or financial data in code, fixtures, tests or docs. Use obviously fake values.
- `OLD_BILL_TRACKING_FINDINGS.md` (and any `*FINDINGS*` file) is never committed; `privacy:check` fails on it.
- Test mode runs only with `?test=1` plus a dev server or `VITE_TEST_MODE=1`; production builds must not contain it (`scripts/test-mode-bundle.test.ts`).
- After any `npm i`, `package-lock.json` must have no `git+ssh` URLs (rewrite the app-kit one to `git+https`), or CI install fails.
- Money is integer cents, dates are `YYYY-MM-DD`.
- Changes under `src/**`, `scripts/**`, `tests/**` need a note in `docs/playbook-notes/`.
- Run typecheck, test, build, privacy:check and verify before opening a PR.

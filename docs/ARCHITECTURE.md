# Architecture

- SPA: Vite 7 + React 19 + TypeScript (strict). Node 22. No backend state in the scaffold.
- `src/domain/`: pure TypeScript, no runtime dependencies, no timezone math. Dates are `YYYY-MM-DD` strings, money is integer cents. Contract: `docs/DOMAIN-RULES.md`; product design: `docs/SPEC.md`.
- `src/data/`: the one repository interface (`repository.ts`) with in-memory and IndexedDB implementations; no Supabase or auth calls. Screens read and write only through it.
- `src/shell/`: app shell, hash router, five-tab routes, external store (`useSyncExternalStore`), clock, money input. `src/screens/`: one screen per tab (Cycle, Calendar, Summary, Settings, Bills, Edit, Accounts, Set-asides and Spending are built; `PlaceholderScreen` is only the page-not-found view). `src/ui/`: shared pieces (notice, sheet, icons). `src/styles/app.css`.
- Theme, layout and install prompts come from `@fawxzzy/app-kit` v0.1.0 (git dependency, pinned tag); never copy its code.
- `src/testmode/`: test mode (jump to a date, sample data, step cycles, `window.__finance.playthrough`). Gate: `?test=1` AND (Vite dev server or `VITE_TEST_MODE=1`); loaded by dynamic import so production bundles exclude it (`scripts/test-mode-bundle.test.ts`).
- `src/sw.ts`: service worker (vite-plugin-pwa `injectManifest`): precache, `push`, `notificationclick`.
- `dist/app-version.json`: static `{ buildId, builtAt }` written by `scripts/build-id.ts` during the Vite build (served no-cache); `buildId` is also the client constant `__BUILD_ID__` (from `VERCEL_GIT_COMMIT_SHA` or `GITHUB_SHA`, else `dev`).
- `supabase/`: migration and rollback for the Supabase schema `finance` (owner-only RLS, explicit grants). Contract: `docs/DATABASE.md`; proven in pglite by `tests/db/`.
- `brand/source/`: the pinned icon v2 PNG; `brand/icon-surfaces.json`: every generated surface with its sha256; `public/`: manifest, generated icons, launch images and og image (`npm run icons`, see docs/BRAND.md). `src/styles/brand.css`: the lime theme over the app-kit tokens.
- Git-triggered Vercel deploys are off (`vercel.json`); deploys are explicit.
- Gates: typecheck, vitest, build, `privacy:check`, and Playbook verify (`npm run verify`). Notes for Playbook-governed changes go in `docs/playbook-notes/`.

# Architecture

- SPA: Vite 7 + React 19 + TypeScript (strict). Node 22. No backend state in the scaffold.
- `src/domain/`: pure TypeScript, no runtime dependencies, no timezone math. Dates are `YYYY-MM-DD` strings, money is integer cents. Contract: `docs/DOMAIN-RULES.md`; product design: `docs/SPEC.md`.
- `src/sw.ts`: service worker (vite-plugin-pwa `injectManifest`): precache, `push`, `notificationclick`.
- `dist/app-version.json`: static `{ buildId, builtAt }` written by `scripts/build-id.ts` during the Vite build (served no-cache); `buildId` is also the client constant `__BUILD_ID__` (from `VERCEL_GIT_COMMIT_SHA` or `GITHUB_SHA`, else `dev`).
- `supabase/`: migration and rollback for the Supabase schema `finance` (owner-only RLS, explicit grants). Contract: `docs/DATABASE.md`; proven in pglite by `tests/db/`.
- `public/`: manifest, icon SVG source, rendered PNGs (`npm run icons`).
- Git-triggered Vercel deploys are off (`vercel.json`); deploys are explicit.
- Gates: typecheck, vitest, build, `privacy:check`, and Playbook verify (`npm run verify`). Notes for Playbook-governed changes go in `docs/playbook-notes/`.

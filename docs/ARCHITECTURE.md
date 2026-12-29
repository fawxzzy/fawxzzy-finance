# Architecture

- SPA: Vite 7 + React 19 + TypeScript (strict). Node 22. No backend state in the scaffold.
- `src/domain/`: pure TypeScript, no runtime dependencies, no timezone math. Dates are `YYYY-MM-DD` strings, money is integer cents. Contract: `docs/DOMAIN-RULES.md`; product design: `docs/SPEC.md`.
- `src/sw.ts`: service worker (vite-plugin-pwa `injectManifest`): precache, `push`, `notificationclick`.
- `api/app-version.ts`: Vercel function returning `{ buildId }` (`no-store`); the client compares it with `__BUILD_ID__` (from `GITHUB_SHA` or `VERCEL_GIT_COMMIT_SHA`, else `dev`).
- `public/`: manifest, icon SVG source, rendered PNGs (`npm run icons`).
- Git-triggered Vercel deploys are off (`vercel.json`); deploys are explicit.
- Gates: typecheck, vitest, build, `privacy:check`, and Playbook verify (`npm run verify`). Notes for Playbook-governed changes go in `docs/playbook-notes/`.

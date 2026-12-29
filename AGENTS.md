# AGENTS.md

Fawxzzy Finance: a bills app (Vite 7, React 19, strict TypeScript, Node 22).

## Commands
- `npm ci`, `npm run dev`, `npm run typecheck`, `npm test`, `npm run build`
- `npm run privacy:check`, `npm run verify` (Playbook), `npm run icons`

## Layout
- `src/domain/` pure logic and types (contract: `docs/DOMAIN-RULES.md`), `src/sw.ts` service worker, `api/` Vercel functions, `scripts/` tooling, `docs/` spec, rules, notes.

## Rules
- No real personal or financial data in code, fixtures, tests or docs. Use obviously fake values.
- `OLD_BILL_TRACKING_FINDINGS.md` (and any `*FINDINGS*` file) is never committed; `privacy:check` fails on it.
- Money is integer cents, dates are `YYYY-MM-DD`.
- Changes under `src/**`, `scripts/**`, `tests/**` need a note in `docs/playbook-notes/`.
- Run typecheck, test, build, privacy:check and verify before opening a PR.

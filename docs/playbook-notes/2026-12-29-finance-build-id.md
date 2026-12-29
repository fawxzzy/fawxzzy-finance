# 2026-12-29 Finance build id probe

- WHAT: `scripts/build-id.ts` Vite plugin writes `dist/app-version.json` (`buildId`, `builtAt`) at build; `api/app-version.ts` removed; `vercel.json` rewrite excludes `/app-version.json` and adds a no-cache header; deploy script, test and docs probe `<url>/app-version.json`.
- WHY: `--build-env` is build-time only; the serverless function read `process.env` at runtime and would return `dev`, so the probe could not prove the live commit.
- Rule: build id precedence is `VERCEL_GIT_COMMIT_SHA`, then `GITHUB_SHA`, then `dev` (the client `__BUILD_ID__` uses the same resolver).
- Status: no deploy performed.

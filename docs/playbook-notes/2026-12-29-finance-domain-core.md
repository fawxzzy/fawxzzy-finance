# 2026-12-29 Finance domain core

- WHAT: Pure TypeScript domain core in `src/domain/` (dates, money, schedules, bank holidays and payday shifts, occurrences and statuses, pay cycles, cycle math and the main number, summaries and the monthly block, accounts and paycheck split, payoff, reminders, deterministic sample data) with 280+ vitest tests, `npm run test:coverage` (v8, 95% line threshold on `src/domain`, enforced in CI) and the contract decisions appended to `docs/DOMAIN-RULES.md` section 11.
- WHY: One tested source of truth for every number the app shows ("bills due by next pay", left over, month totals) before any screen or database exists; the spec's worked example is a test and must leave exactly $475.00.
- Rule: no `Date`, no floats in sums, no clock reads (`today` is always passed in), no runtime dependencies; any change to a rule updates `docs/DOMAIN-RULES.md` and a test in the same PR; sample data is obviously made up.
- Status: domain logic and tests only; no UI, no storage, no deploy, no database.

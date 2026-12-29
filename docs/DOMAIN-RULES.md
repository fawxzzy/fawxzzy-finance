# Fawxzzy Finance — domain rules (implementation contract)

Derived from `docs/SPEC.md` (signed-off design doc, rev 38). Where the spec left a detail open, the choice is recorded here under **Decision** so code, tests and UI agree. Pure TypeScript, no runtime dependencies, no `Date` timezone math: every date is a local calendar date string `YYYY-MM-DD`; money is integer cents.

## 1. Primitives (`src/domain/dates.ts`, `money.ts`)
- `IsoDate` = `YYYY-MM-DD`. Helpers: `addDays`, `diffDays`, `weekday` (0 Sun..6 Sat), `daysInMonth`, `addMonthsClamped(date, n, dayOfMonth)` (day 31 in a 30-day month → 30; Feb → 28/29), `compare`, `min/max`, `startOfWeek` (Monday), `startOfMonth`, `endOfMonth`, `startOfYear`.
- Money: integer cents everywhere; `formatCents(c) -> "$1,234.56"` (negative `-$12.00`). Never floats in storage or sums.

## 2. Schedules (`src/domain/schedule.ts`)
`Schedule = { repeats, anchor: IsoDate, dayOfMonth?, secondDayOfMonth?, everyMonths?, start?: IsoDate, end?: IsoDate }`.
- Bill `repeats`: `daily | weekly | biweekly | semimonthly | monthly | every_n_months | yearly | one_time`.
- Paycheck `repeats`: `weekly | biweekly | semimonthly | monthly | irregular | contract | one_time`.
- Due rule mapping (spec "day of the month / a weekday / a date"): weekly & biweekly count from `anchor` (its weekday; biweekly = every 14 days from anchor, both directions); monthly & every_n_months use `dayOfMonth` (default = anchor's day), stepping from anchor's month, clamped; semimonthly uses `dayOfMonth` + `secondDayOfMonth` (default 1 and 15), both clamped; yearly = anchor's month/day (Feb 29 → Feb 28 in non-leap years); one_time = anchor only; daily = every day from `start ?? anchor`.
- **Decision (contract):** `contract` = a repeating paycheck with an interval (`contractInterval: weekly|biweekly|monthly`) and a **required** end date.
- `irregular` generates nothing; each payment is a manual occurrence (see §4).
- `occurrencesBetween(schedule, from, to)` returns scheduled dates in `[from, to]`, honouring `start`/`end` (inclusive). Must be correct for windows far from the anchor (years before/after) without iterating from the anchor day by day.

## 3. Bank holidays + paydays (`src/domain/holidays.ts`)
- US Federal Reserve holidays: New Year's Day, MLK Day (3rd Mon Jan), Presidents Day (3rd Mon Feb), Memorial Day (last Mon May), Juneteenth (Jun 19), Independence Day (Jul 4), Labor Day (1st Mon Sep), Columbus Day (2nd Mon Oct), Veterans Day (Nov 11), Thanksgiving (4th Thu Nov), Christmas (Dec 25). Fixed-date holiday on Sunday → observed Monday; on Saturday → **not** observed (Fed is open Friday).
- Business day = Mon–Fri and not an observed holiday.
- Paycheck `holidayRule`: `before` (default) | `after`. A payday on a non-business day shifts to the previous (or next) business day. The occurrence keeps its `scheduledDate` (identity) and gets `date` = shifted date; UI shows the shifted date with a "moved from Sat Jan 17" note.
- **Decision:** bills are not holiday-shifted (spec only shifts paydays).

## 4. Occurrences (`src/domain/occurrences.ts`)
- Identity: `${kind}:${templateId}:${scheduledDate}`; kind `bill | paycheck | setaside`.
- Stored records (`OccurrenceRecord`) override generated ones by identity: `status: 'paid' | 'skipped' | 'received' | null`, `actualAmountCents?`, `actualDate?`, `overrideAmountCents?` ("a different amount this time"), `overrideDate?`, `note?`. Irregular paychecks are records with `manual: true` and no generated twin.
- Effective amount: `actualAmountCents` when paid/received, else `overrideAmountCents`, else template amount.
- Status (bills), given `today`:
  - record `skipped` → **Skipped** (struck through, counts 0)
  - record `paid` → **Paid** (Cleared)
  - template `autoMarkPaid` and `date < today` → **AutoMarked** (Cleared, "auto" tag, amount = template/override)
  - `date < today` → **Unconfirmed** (amber, counted as still owed)
  - template `dateIsEstimate` → **EstimatedDate** (`~` before the date)
  - else **Expected**
- Status (paychecks): `received` record → **Received** (real amount); `date < today` → **Unconfirmed**; else **Expected**. Skipped allowed too.
- **Decision:** "date has passed" means `date < today`; a bill due today is still Expected.
- Paused bills generate no occurrences and appear in no total (they stay in the Bills list with their reason).

## 5. Cycles (`src/domain/cycles.ts`)
- Cycle boundaries come from the **primary** paycheck's shifted paydays. **Decision:** the first paycheck created is primary; Settings/paycheck edit can change it. A cycle is `[payday, nextPayday)`.
- Other paychecks whose occurrence date lands inside the cycle add to money in.
- No primary paycheck (none, or only irregular) → **Decision:** cycles fall back to calendar months, labelled "Month cycle".
- `cycleContaining(date)`, `nextCycle`, `prevCycle`.

## 6. Cycle math (`src/domain/math.ts`) — `computeCycle(data, cycle, today)`
Lines, each tagged confirmed vs expected:
1. **Money in** = Σ paycheck occurrences in cycle (Received → actual, else expected amount; Skipped → 0).
2. **Bills** = Σ bill occurrences with `date` in cycle, excluding Skipped, paused, and card payments (rule 6.4). Paid → actual amount.
3. **Overdue** (only when the cycle contains `today`): every Unconfirmed bill occurrence dated before the cycle start (look back up to 12 months) rolls in as its own "Overdue" group and is counted. Not added to future or past cycles.
4. **Credit cards:** a bill paid from a credit-card account counts once on its own date like any bill. A bill whose `paysAccountId` is a credit-card account is the card's own payment: listed, shown "not counted again", counts 0.
5. **Set-asides** = for each enabled set-aside, once per occurrence of its `fromPaycheckId` paycheck in the cycle (no `fromPaycheckId` → the primary paycheck). Transfers: they lower left over but are never a bill or spending in summaries.
6. **Save for it:** a yearly (or every_n_months) bill with `saveForIt` adds a per-cycle reserve line = round(amount × cycleDays / periodDays) (periodDays 365 for yearly, 30.44×N for every N months) to every cycle, and in the cycle the bill lands its own line counts 0 ("covered by your savings"). Without `saveForIt` it counts in full only in its landing cycle.
7. **Daily allowance** (if on) = allowanceCents × days in cycle.
8. **Left over (planned)** = money in − bills − overdue − set-asides − save-for-it reserves − allowance. Labelled "a plan, not the cash in your account".
- Everyday spending: quick-log entries in the cycle are summed and shown against the allowance ("$X over/under"). Logged spending never counts as a bill. **Decision:** when the allowance is off, show "Left after logged spending" = left over − logged, as a secondary line.
- Groups on the Cycle screen, in order: Paychecks (top) · Overdue · Due (date order) · Set-asides · Everyday spending · Cleared (Paid + AutoMarked, with actual amounts) · Left over (bottom). Skipped rows stay in Due, struck through.
- **Main number** "Bills due by next pay" = Σ effective amounts of bill occurrences with status Expected/EstimatedDate/Unconfirmed dated in `[today, nextPayday)` + all Overdue. Card payments count 0.
- **Golden test (spec worked example):** primary paycheck biweekly anchor Fri 2027-01-15 $2,000; Rent 17th $900; Car 20th $350; Phone 22nd $60 `dateIsEstimate`; Streaming 25th $15 paid from a credit card; set-aside $200 groceries → savings. Cycle 2027-01-15..2027-01-28 → left over **$475.00**.

## 7. Month / summary (`src/domain/summary.ts`)
- Periods: day, week (Mon–Sun), cycle, month, year.
- **Month view rule:** month totals = Σ of every cycle that **starts** in the month (3-paycheck months show the extra check). Year = Σ of its months. Day/week = occurrences dated in the period.
- Totals: money in, bills out, paid so far (Paid + AutoMarked + Received), still due (Expected + EstimatedDate + Unconfirmed), left over. Split by category or by paid-from account.
- **Monthly block** (spec Purpose): take-home for a 2-paycheck month (2 × primary paycheck if weekly/biweekly; its monthly equivalent otherwise; plus monthly equivalents of other scheduled paychecks) − monthly-equivalent bills − savings target = left per month; ÷ (52/12) = left per week; labelled "before food and gas".

## 8. Accounts (`src/domain/accounts.ts`)
- Account: nickname, type `checking | savings | credit_card | loan | cash`, optional `last4` (max 4 digits; never a full number — validated), optional `balanceCents` + `balanceAsOf`.
- Projection to the end of a cycle: start at `balanceCents` on `balanceAsOf`; apply every event dated after `balanceAsOf` and before the cycle end: paycheck split parts (in), set-aside transfers (out of deposit account, into target), bills paid from the account (out; on a card = owed goes up), payments with `paysAccountId` (owed goes down on the target card/loan). Skipped excluded. Balance older than 30 days → labelled "old".
- **Paycheck split:** parts = the paycheck's set-asides (fixed) + optional `coverBills` part (keeps Σ this cycle's bills paid from that account) + `remainder` part (account). No split → whole paycheck to its deposit account.
- Each bill row shows its paid-from account.

## 9. Payoff (`src/domain/payoff.ts`)
- Balance left = `balanceCents` − Σ paid amounts of occurrences dated after `balanceAsOf`.
- Estimated payoff date: step the bill's schedule from today, monthly interest = APR/12 on the balance before each payment; returns date, or `never` when a payment ≤ interest. Cap 50 years.

## 10. Reminders (`src/domain/reminders.ts`)
- Setting `reminderDaysBefore` (default 2, 0–14) and on/off. A reminder is due for every unpaid, non-skipped, non-paused bill occurrence whose date − daysBefore == today. Dedupe key = occurrence identity + daysBefore.

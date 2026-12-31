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
- **Decision (changed schedules, 2026-12-31):** `Schedule.previous?: Schedule` is the rule a schedule replaced. Editing an item's next date or its repeat rule (how often, the month day or days, the count, a contract's interval) restarts the schedule on its `start` (the new date, or a later typed start) and keeps the old rule as `previous`, ended the day before the old next date (or the new date, if earlier), extended through the last marked date before the new one (a bill paid early stays paid). Changing only the start or end keeps the stored anchor. Dates before `start` come from `previous` (its own `start`/`end` apply, recursively); dates from `start` on come from the new rule. The form refuses a moved next date before today, and refuses any save whose schedule would leave one of the item's paid / received / skipped / moved dates off it (`savedProblems` in the edit flow), so those past dates and records keep their dates; nothing else of the old rule comes due between the old next date and the new one. Unmarked dates the old rule had after the old next date are dropped by design (that is what moving the date means). On a changed schedule `start` is the restart day, not the item's own start: a bill's own start (or none) is the `start` of the first rule (`firstStart`), and a bill has no dates before each rule's `start ?? anchor` (`withBillStarts`). The rule in force on a date is `ruleOn(schedule, date)`. The full saved schedule, every `previous` included, goes through `validateSchedule`, which also refuses one longer than the database's `octet_length(schedule::text) <= 4000` check (`MAX_SCHEDULE_BYTES`, about 30 monthly moves; compacting old rules is a follow-up); a contract paycheck's `previous` is stored as its concrete interval (`weekly|biweekly|monthly`) with its end. A `previous` that would add no date is not kept. Stored inside the `schedule` jsonb column; no schema change.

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

## 11. Decisions where the contract was silent (implemented in `src/domain/`)
Each of these is covered by a test in `src/domain/__tests__/`.

- **Decision (schedule bounds):** bills never occur before `schedule.start ?? schedule.anchor`. Paychecks generate in both directions unless `start` is set (past cycles need past paydays). An invalid date throws `RangeError`; `validateSchedule` reports problems in plain sentences first. A window longer than about 200 years throws.
- **Decision (dates on occurrences):** `date` ignores `actualDate`, so cycle membership never changes when a bill is marked paid on another day. `overrideDate` moves an occurrence; `movedFrom` is set whenever `date !== scheduledDate`. A skipped payday still bounds cycles. Manual (`manual: true`) records are never holiday-shifted.
- **Decision (primary paycheck):** the one flagged `isPrimary` among non-irregular paychecks, else the first non-irregular one. A date with no primary payday on either side (none, before its `start`, after a contract ends) gets a calendar-month "Month cycle", trimmed to adjoin the neighbouring payday cycle so cycles never overlap.
- **Decision (confirmed):** Confirmed = Paid or Received only. AutoMarked is Cleared but not confirmed (its amount comes from the template or override).
- **Decision (bill type):** `Bill.billType` (optional: fixed, fixed_term, variable, payoff, one_time; DB `bills.bill_type`) is a label the Bills form sets and the list shows; cycle math does not read it. Records without it derive one: one_time repeat, else a `paysAccountId` means payoff, else an `end` date means fixed_term, else fixed.
- **Decision (groups):** Cleared = Paid + AutoMarked. Due holds the rest, Skipped included (counts 0).
- **Decision (overdue and card payments):** an overdue card payment is listed at 0. Look-back is 12 months, inclusive of the day exactly 12 months before the cycle start.
- **Decision (save for it):** a save-for-it bill counts 0 everywhere in cycle math (its landing cycle, and overdue) because the reserve already covers it; there is no true-up when the real amount differs. The reserve applies to every cycle except before the bill's own explicit `start` (the first rule's, `firstStart`; a restart day of a changed schedule does not stop it) or after its `end`; on a changed schedule the rule in force on the cycle's last day decides whether it saves and at what rate, and a landing date is covered only if the rule in force on that date saves for it; paused bills reserve nothing. Yearly: `round(amount x cycleDays / 365)`; every N months: `round(amount x cycleDays / (30.44 x N))`, half away from zero, integer arithmetic. Day and week summaries have no reserve lines, so they count save-for-it bills in full.
- **Decision (set-asides):** skipped paycheck occurrences do not trigger a set-aside. With no primary paycheck and no `fromPaycheckId` a set-aside applies once per cycle (dated at the cycle start). A `fromPaycheckId` that matches no paycheck applies 0.
- **Decision (main number):** "Bills due by next pay" as written (Unconfirmed in `[today, nextPayday)`) cannot match anything, because Unconfirmed means `date < today`. It is the sum of every owed bill (Expected, EstimatedDate, Unconfirmed) dated from 12 months back through the day before the next payday (`cycle.end`). Card payments and covered save-for-it bills count 0.
- **Decision (summary):** `paidSoFar` = bills Paid + AutoMarked; Received paychecks are reported separately as `receivedSoFar`. `billsOut` includes overdue roll-ins. Day and week views skip allowance, set-asides, reserves and overdue. Category `Uncategorized`, account `none`; zero-counted lines (card payments, covered bills, skipped) are left out of the splits.
- **Decision (monthly block):** only the primary paycheck is doubled (weekly or biweekly, or a contract on those intervals). Other paychecks use monthly equivalents: weekly x 52/12, biweekly x 26/12, semimonthly x 2, monthly x 1, irregular and one-time 0. Bills: daily x 365/12, weekly, biweekly and semimonthly as above, every N months / N, yearly / 12, one-time 0. Paused bills, card payments, and ended bills or paychecks (`end` before today) are excluded. Savings target defaults to 0. Per week = per month x 12/52.
- **Decision (accounts):** a split is set-asides drawn from the deposit account (or with no from-account), then `coverBills` (capped at paycheck minus fixed parts), then `remainder` (new optional `Paycheck.remainderAccountId`, default the deposit account, never below 0). A set-aside with a different `fromAccountId` is a plain transfer out of that account. Credit-card and loan accounts store the amount owed (charges raise it, payments lower it). Only accounts with both `balanceCents` and `balanceAsOf` are projected. A balance is "old" after more than 30 days. Events use the occurrence `date`.
- **Decision (payoff):** the balance lives on the `paysAccountId` account; Paid and AutoMarked payments dated after `balanceAsOf` and before today reduce it. Interest per payment = APR / payments per year (monthly = APR/12 as in section 9; weekly 52, biweekly 26, semimonthly 24, every N months 12/N, daily 365). Returns `never` when a payment is not larger than the interest, the balance outlasts 50 years, or the schedule ends first; `unknown` with no balance or a paused bill; `paid_off` when nothing is owed.
- **Decision (reminders):** only Expected and EstimatedDate occurrences (owed, dated today or later) are reminded, `daysBefore` days ahead. `reminderDaysBefore` is truncated and clamped to 0 to 14; a non-finite value uses 2. Key = `occurrenceId:daysBefore`, so changing the lead time sends again.
- **Decision (contract):** contract paychecks need both `end` and `contractInterval`; without either they generate nothing and `validateSchedule` says why.
- **Decision (types):** `FinanceData` bundles accounts, bills, paychecks, set-asides, records, settings and the spend log; every domain function takes it plus an explicit `today`, so nothing reads a clock.
- **Decision (bill look and notes):** `Bill.icon`, `Bill.color` and `Bill.notes` are optional and never read by cycle math (src/domain/billStyle.ts). Icon is one of `BILL_ICONS`, color one of `BILL_COLOR_NAMES` (a `#hex` already stored is still drawn); a value outside the sets reads as "none". Without a color a bill is drawn in a palette color picked from its id (`billColor`), the same on every visit. Notes are trimmed, at most 500 characters, and empty means the field is left off. The form, the Bills list row, the Calendar dots and day list, and the JSON export all read these same fields. DB mapping (columns already exist in `finance.bills`): `icon` to `icon`, `color` to `color`, `notes` to `notes`; the adapter lane maps them, no migration is needed.
- **Decision (everyday spending):** `SpendLog.category` is optional (DB `spend_logs.category`; the entry note is `spend_logs.note`). The helpers in src/domain/spending.ts are the only way to say "the entries in a span" (`spendBetween`, also used by `computeCycle`), "what is left of today's allowance" (`dayAllowance` = allowance minus logged that day, negative means over, 0 when the allowance is off) and "logged by category" (`spendByCategory`, no category reads as Uncategorized). A spend line is named by its note, else its category, else "Everyday spending". The Everyday spending screen (`/spending`, under the Cycle tab) shows these numbers and writes only `spendLog` entries and the two allowance settings; logged spending is never a bill.

- **Decision (paycheck and set-aside look):** `Paycheck.icon`/`Paycheck.color` and `SetAside.icon`/`SetAside.color` are optional, use the same sets as a bill (`BILL_ICONS`, `BILL_COLOR_NAMES`; a stored `#hex` is kept) and are never read by cycle math. A record stored without them loads as "none". Unlike a bill, a paycheck or set-aside with no color of its own is not given one from its id: it draws in the app accent, and a plain one (no icon, no color) shows no badge. They show beside the name on the Cycle rows, the Calendar day list (a paycheck's own color also colors its Calendar diamond), the Set-asides list and the Accounts paycheck split (the paycheck and each set-aside part, `SplitPart.setAsideId`), and travel in the JSON export. One picker (`src/ui/LookPicker.tsx`) and one badge (`BillBadge`) serve bills, paychecks and set-asides. DB mapping (columns already exist, no migration): `paychecks.icon`/`color` and `set_asides.icon`/`color`.

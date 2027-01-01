# Review fixes after Vault shipped (2026-12-31)

- WHAT: the seven findings of the post-ship screen review: five fixed, one not reproduced, one by design (see each).
  1. Fixed. Cycle rows: a reserve (set-aside) line has no date, and `LineRow` prefixed every part of the sub line with
     ` · `, so it read "· saving for it". The parts are now built by `rowSubParts()` (`src/screens/cycle/describe.ts`)
     and joined, so a missing part never leaves a dangling separator.
  2. Fixed (round 2 after the independent review's HOLD). Edit a bill: the form asks for the NEXT due date and the
     review shows "Next date", but `scheduleFields()` prefilled the stored anchor, which is usually the first due date,
     long past. Round 1 re-anchored the stored schedule and saved the old anchor as a new `start`, which showed that
     past date as "Starts", let Feb to Apr still come due after the person moved the next date to May, and rewrote an
     untouched schedule on save. Round 2 splits showing from saving (`src/screens/edit/draft.ts`):
     - `nextScheduledDate()` is for showing only: the real next date on or after today, clamps honoured (a 31st bill
       shows Feb 28, a Feb 29 yearly bill shows 2027-02-28). Only the window from today is computed, so an anchor years
       back is cheap (the old proof loop took ~196 ms for a 2016 daily anchor).
     - A stored start already past is kept out of the form (`base.hiddenStart`); the review says "Already started".
     - `savedSchedule()` decides what is stored: schedule untouched = the stored schedule byte for byte; next date left
       as shown but another field changed = the stored anchor and past start stay (past dates stay); next date moved
       (or a new rule that does not land on the date shown) = see round 3.
     - Round 3 (second HOLD, at 70b7d1c): round 2's restart stored the new rule alone (`built`), dropping the hidden
       past start and the stored anchor. A bill then started on the new date, so every past date went, paid ones
       included (a payoff bill's balance left went from 470000 back to 500000 cents and account projections lost the
       payments); a paycheck has no start fallback, so a monthly one moved Feb 17 to May 17 still had Feb 17, Mar 17
       and Apr 16 due, and one with a past start got pay invented before it. Root cause: one `Schedule` is one rule,
       so a phase change (the 17th becoming the 18th) cannot keep the old dates, and records alone cannot pin them (a
       record is only seen when its date is on the rule). Fix: `Schedule.previous` (DOMAIN-RULES section 2): the
       restart stores the new rule from the new date (`start`) and keeps the stored rule as `previous`, ended the day
       before the date shown as next; `occurrencesBetween` takes dates before `start` from it. Past dates before the
       date shown keep their dates and records, and nothing on either rule comes due between the old next date and the
       new one (round 4 found two holes in this: a next date moved into the past, and a bill paid early). It lives in the `schedule` jsonb (no schema change); a level that would add no date is dropped, so
       moving twice before the first new date does not nest; a contract's earlier rule is stored as its interval. Same
       class, same fix: changing the repeat rule (monthly to weekly, to one time, a paycheck to irregular) also kept no
       past before. The review's "Next date" now shows where the saved schedule really lands (a new month day can
       move it).
     - Round 4 (third HOLD, at 389bbfe): (a) the reserve read `schedule.start`, which on a changed schedule is the
       restart day, so a save-for-it yearly bill moved from 2026-06-01 to 2027-07-01 lost its reserve in every cycle
       before the new date (3452 cents in the 2027-01-15 cycle, then nothing). The reserve now runs from the first
       rule's own start (`firstStart`), its rate and eligibility come from the rule in force on the cycle's last day,
       and a landing date is "covered by savings" only if the rule in force then saves for it (`ruleOn`). (b) The
       "due" step accepted a past next date: moving to 2026-12-01 ended the old rule there and dropped the Dec 17
       payment (balance left 470000 to 480000 cents). A moved next date before today is now refused; the old rule is
       extended through the last marked date before the new one (a bill paid early stays paid); and any save whose
       schedule would leave a marked date off it is refused with the day named (`savedProblems`). (c) Docs and the
       PR body said past records stay "exactly where they were"; reworded to what the code guarantees. (d) The
       `previous` chain grows by one rule per move after a date has passed, and the database refuses a schedule over
       4000 bytes (`octet_length(schedule::text)`): `validateSchedule` now refuses it first with a plain sentence
       (`MAX_SCHEDULE_BYTES`, drift-tested against the migration); compacting old rules is a follow-up. (e) The save
       path never ran `validateSchedule` on the stored schedule (only the built one in "due"); `savedProblems` runs it
       on the full saved schedule, every `previous` included, at the "dates" step (and "due" for one-time items).
       Same class, swept: a new month day, count or contract interval on the kept path re-dated every past day and
       orphaned paid records, so any rule change is now a restart (only a start or end change keeps the anchor); the
       "future anchor is the next date" shortcut ignored a later start or another month day; `earlierRule` forced a
       bill's start to its anchor, losing "no start of its own" (`withBillStarts` applies the anchor bound at every
       level instead). Readers with no change: payoff and summary read the current rule for future dates only.
     - Round 5 (fourth HOLD, at 1bd2aef): (a) the typed Start date was not guarded. On a moved bill a past start
       (Nov 1) re-dated the unmarked past (Nov 17 -> Nov 25, Dec 17 -> Dec 25, overdue Jan 17 -> Jan 25), and a start
       between today and the restart day brought back a date the move skipped (Jan 25). Sweep found it worse on an
       unmoved bill: any typed start dropped every past date before it (a bill has none before its start), the unpaid
       overdue one included. Now, editing: a typed start before today is refused; on an item with past dates a typed
       start before the next date is refused, and one on or after it restarts there (`restarted`), so the past keeps
       its dates; an item not started yet still saves its start as typed. A typed end before today is refused too (it
       dropped the past dates after it; paycheck and fixed-term bill). Month day, count, interval and next date were
       already restarts or guarded (unchanged). (b) `savedProblems` re-judged an untouched stored schedule, so a stored
       every-few-months schedule with no count (prefilled as 1) blocked every edit, even a rename: an untouched
       schedule is now saved as stored without the check.
     - Round 6 (fifth HOLD, at fe0b110): (a) an ended item (no date from today on: a fixed-term bill, a contract)
       shows its stored anchor, long past, and `restarted` took that as the next date, so a typed start or a moved
       next date cut the old rule off the day before its FIRST date: a bill ended Nov 30 lost Sep 17, Oct 17 and Nov 17
       (with Oct 17 paid, the unpaid Nov 17), an ended contract lost every payday Oct 9 to Dec 18, and a moved next date
       alone saved a schedule with no date at all. Root cause: the restart cut and the restart day were read from the
       shown date, which is the next date only when one exists. Now the cut is never before today and a repeating
       restart never starts before today, so the stored rule keeps every past date; a moved next date (or a new bill's
       due date) after the end is refused in plain words. (b) The end guard worked one way only: a past end pushed
       later, or dropped (fixed-term made fixed), brought back the dates between the old end and today as unconfirmed
       (overdue 10000 -> 20000 cents; a contract extension re-added Jan 1 and Jan 15 pay). Now that save restarts
       today (`reopensEnded`), the stored rule kept for the past. Sweep (same root: a past shown date used as the
       restart point): a changed month day on an ended bill re-dated its past (now restarts today); a past one-time
       bill made monthly brought back every month since it (now keeps its one date, then monthly from today); a
       repeating bill made one-time could take a past date and drop the past after it (now refused like a moved
       date); a one-time item's own date may still be corrected into the past. Not changed: Review shows the stored
       anchor as "Next date" for an untouched ended item (a look change, follow-up; fixed in round 7). 12 new tests,
       each failing with the fix reverted.
     - Round 7 (Zac asked to fix the review page's open item): an ended bill opened in Edit showed "Next date Thu Sep
       17, 2026", its stored first date. Root cause: `nextScheduledDate` falls back to the stored anchor when no date
       lies ahead, and the Review row and the form's "Next due date" label took that fallback as a next date. Now
       `endWithNoDateAhead` tells "no date left" apart from "cannot say" (one time, irregular, an unusable schedule):
       the Review row says "Ended Mon Nov 30, 2026" (the Bills list's "Ended <date>" wording), or "None left: it ends
       <date>" when the end is still ahead but no date is left before it; a new fixed-term bill entered with a past end
       says it ended too. The form keeps the stored date in its field (the restart rules and the byte-for-byte untouched
       save read it) but labels it "A due date it counts from", with the hint "This bill ended <date>, so it has no next
       due date. A later end date starts it again from today." (paychecks: "no next payday"). Nothing stored changes:
       `nextScheduledDate` and `savedSchedule` return what they did. 7 new tests (6 in `draft.test.ts`, 1 in
       `EditScreen.test.tsx`); run on fd46aaa they fail (Review showed "Thu Sep 17, 2026"); with the helper disabled
       6 of 7 fail (the seventh guards running, one-time and irregular rows, which pass either way by design). Sweep:
       Bills list (uses `endedOn`, no), Cycle, Calendar, Summary and payoff (occurrences in a window, no anchor
       fallback), Accounts (no next date) - no other screen calls a past anchor "next".
     - Round 8 (the round-7 reviewer's three P3 notes, Zac 69c2913d:L705: "Ship PR 26, but fix everything needed first"):
       (a) The Bills list said "No date set" for a repeating item whose end is still ahead but has no date left before
       it (a fixed-term bill after its last date, a contract between pay days), while the edit Review already said
       "None left: it ends <date>". Root cause: the row's text only knew "ended" (end before today) and "next date", so
       the third state fell through to the no-schedule words. `buildItems` now carries `endsOn` and the row reads
       "None left: it ends Jan 20" (the Review wording with the list's short date); a bill or paycheck with truly no
       date still says "No date set" / "No payday set". The row text moved to `nextText()` in `model.ts` so it is tested.
       The round-7 sweep had written "Bills list (uses endedOn, no)": it checked the ended case only, not the end-ahead one.
       (b) A past one-time bill made weekly took the old date's weekday (a Thursday in September) for every pay day. A
       one-time date is when it happened, not a rule, so it has no weekday to lend: `withRepeats` and `withBillType`
       now start the new rule on the day the form was opened (its weekday or month day, the earliest it may start) when
       the stored one-time or irregular date is past and untouched; a date the person moved is theirs and is kept; a
       one-time date still ahead is kept; choosing the stored rule again puts the stored date back, so an untouched save
       is still byte for byte. Same class: an irregular item's old date made weekly or monthly, and the bill type step
       (One-time to Fixed). Not the same bug: an ended weekly or monthly item keeps its weekday, it is the same rule.
       (c) An irregular date moved before today was not refused: the irregular rule has no date step, so the moved-date
       check (on the date step) never ran after a date was moved and the rule then set to irregular; the schedule stored
       the past date. It is now refused on the repeat step with the same plain words (notice box, not red text); an
       irregular date left as shown, today or later, or an untouched irregular item saves as before.
       11 new tests (3 in `model.test.ts`, 8 in `draft.test.ts`); each fails with its fix reverted (mutation-checked).
     Open follow-ups (disclosed, not fixed here): (1) the `previous` chain is never trimmed; the 4000-byte database
     limit is enforced and tested. (2) Changing a yearly save-for-it bill to monthly drops save-for-it and hits the
     CURRENT cycle, not only the past: an unpaid overdue $1,200 yearly bill goes from overdue 0 to 120000 cents and
     money left from 168397 to 53000. It errs on the safe side (money left is understated, never overstated), but it
     is a real change to this cycle. (3) A new day of the month restarts from the date shown: a 31st bill changed to
     the 20th with Jan 31 still ahead skips January (money left overstated; Review shows "Next date Feb 20").
     Default kept, needs Zac OK. The alternative, restarting from today, double-bills January when Jan 17 is already
     past. A money-rule choice, so it is not changed here.
     Same-class fixes: a twice-a-month schedule with no stored days prefills the domain's 1st and 15th, and a new date
     never rewrites those two days; an every-few-months schedule with no stored count prefills 1 (the domain default),
     not the blank form's 3; a 31st bill shown on Feb 28 still carries its day along when the date moves; the edit
     screen builds its first draft once per item (`useMemo`), not on every render.
  3. Not reproduced. Tap targets: measured with getBoundingClientRect on the production build, every named control is
     already 44px tall; no change.
  4. Fixed in the kit. Contrast: light secondary ink and every placeholder now meet AA (`--fx-subtle` light 100 99 94,
     light `::placeholder` uses it), consumed here by the kit pin.
  5. Fixed. Menu "+": the header quick button appeared only while the menu was open and narrowed the title. Adding is
     now the menu panel's first row, so the header holds only the toggle. Its visible text is "Add new" (accessible
     name "Add new bill or paycheck") so it sits on one line in the 216px kit panel; "Add a bill or paycheck" wrapped to
     two lines at 390 and 320 px.
  6. By design, not Finance. Sign-in "Welcome" weight: that page is FawxzzyWeb's account page (Auth Surface v2, title
     weight 300 by design).
  7. UNVERIFIED here. Light install and sign-in screens and every affected screen dark and light are re-captured by a
     separate capture lane; nothing in this note proves them until the updated review page exists.
- Kit pin: `github:fawxzzy/fawxzzy-app-kit#f47911b1834a74b6c7ffd68f51312fcc3dd8799d` (kit PR #4 head), lock `git+https`. Re-pin
  to the next release tag once that PR is merged and tagged.
- Rule: a sub line made of optional parts is built as an array and joined; never prefix a separator to a part.
- Rule: a form field labelled "next" is prefilled from the schedule's real next date, and that shown value is never
  written back as if the person had typed it: an untouched schedule saves exactly as stored. An item with no date
  left has no next date: a fallback date (the stored anchor) is never shown under a "next" label (round 7).
- Failure Mode: a helper that returns a fallback value on "none found" hides the difference between "no answer" and
  "the answer is none"; callers that show it must be able to tell them apart (`dateAhead` returns 'none').
- Failure Mode: review findings about size from screenshots; measure the box before filing (finding 3).
- Rule: an edit that changes a schedule's date or rule keeps the old rule for the past (`Schedule.previous`); prove it
  with balance left, paid records and account projections before and after, for bills AND paychecks (no start fallback).
- Failure Mode: a test pinned the bug as intended (round 2 asserted the past start was dropped on a move); a test that
  asserts data is dropped needs a stated reason the data is not wanted.
- Failure Mode: a field whose meaning changes in a new shape (`start` became the restart day once `previous`
  existed) breaks every old reader silently; when a field is repurposed, grep every reader and give the old meaning a
  named accessor (`firstStart`, `ruleOn`).
- Failure Mode: "the past stays" needs an input guard too: a date field that accepts any day can move the cut into the
  past; refuse it at the step and re-check marked records against the saved schedule.
- Failure Mode: "same dates" proved over a window is not "same record": round 1 kept the dates but rewrote the stored
  schedule and showed a derived past start; test the untouched save byte for byte (`toStrictEqual`).
- Rule: an item's date is a repeat rule's anchor only when it was a next date; the date of a one-time item (or an
  irregular one) is history, so a rule it is made into starts today (round 8). A check that lives on one step must also
  run where the value can be changed without that step (an irregular item has no date step).
- Failure Mode: a same-class sweep answered "no" after checking only the ended case of the Bills list; the sibling state
  (end ahead, no date left) shares the symptom. Sweep by state table: running, none-left, ended, paused, no date.
- Status: built, unit tests green (draft logic mutation-checked: five mutations, each fails a test). Not merged, not
  deployed: held until Zac OKs the updated review page. Captures (dark and light) and the live sign-in check are separate
  lanes and UNVERIFIED in this PR.

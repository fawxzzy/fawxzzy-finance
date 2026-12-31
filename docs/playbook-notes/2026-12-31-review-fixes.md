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
       before the date shown as next; `occurrencesBetween` takes dates before `start` from it. Past dates and their
       paid / received / skipped records stay, and nothing on either rule comes due between the old next date and the
       new one. It lives in the `schedule` jsonb (no schema change); a level that would add no date is dropped, so
       moving twice before the first new date does not nest; a contract's earlier rule is stored as its interval. Same
       class, same fix: changing the repeat rule (monthly to weekly, to one time, a paycheck to irregular) also kept no
       past before. The review's "Next date" now shows where the saved schedule really lands (a new month day can
       move it).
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
  written back as if the person had typed it: an untouched schedule saves exactly as stored.
- Failure Mode: review findings about size from screenshots; measure the box before filing (finding 3).
- Rule: an edit that changes a schedule's date or rule keeps the old rule for the past (`Schedule.previous`); prove it
  with balance left, paid records and account projections before and after, for bills AND paychecks (no start fallback).
- Failure Mode: a test pinned the bug as intended (round 2 asserted the past start was dropped on a move); a test that
  asserts data is dropped needs a stated reason the data is not wanted.
- Failure Mode: "same dates" proved over a window is not "same record": round 1 kept the dates but rewrote the stored
  schedule and showed a derived past start; test the untouched save byte for byte (`toStrictEqual`).
- Status: built, unit tests green (draft logic mutation-checked: five mutations, each fails a test). Not merged, not
  deployed: held until Zac OKs the updated review page. Captures (dark and light) and the live sign-in check are separate
  lanes and UNVERIFIED in this PR.

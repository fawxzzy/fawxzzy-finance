# PR 26 follow-ups: old dates lend no rule, an emptied irregular date is checked (2027-01-01)

- WHAT: the four non-blocking findings of the PR 26 round 8 review, in `src/screens/edit/draft.ts`.
  1. An irregular item has no date step, so an emptied date (cleared on the way to "Irregular") skipped every check and
     saved as it was. The repeat step now asks for a date and runs the whole-schedule check (`savedProblems`, which no
     longer returns early for irregular), so `validateSchedule` (including the too-many-changes size limit) is applied.
  2. Typing today, then toggling the repeat, used to put the stored date back: the form could not tell a date it put
     there from one the person typed. `Draft.lentAnchor` records the date the form itself put in the field; a typed date
     (`withAnchor`) clears it, and only a lent date is taken back.
  3. An ended repeating item (its end passed) made to repeat another way kept its first date's weekday: its anchor is the
     first date it ever had, not a rule. It is treated like a past one-time item (`hasOnlyOldDate`, `borrowsOldDate`):
     the date field starts at today, and choosing the stored rule again restores the old date.
  4. The old past date typed back in after that was "not moved" (same as the stored date), so the due step did not refuse
     it. It now is, with its own sentence.
  Sweep: the stored states (running, ended, no date left before its end, one-time past and ahead, irregular past and
  ahead, ended contract) x every repeat x (as shown, typed today, old date typed back, end cleared) x the list row text
  are one state-table test (`draft-round9.test.ts`). It found one sibling, fixed here: going through "Twice a month" and
  back left the month day on today's day (twice a month never follows a date), so the month day now follows by the rule
  being chosen.
  Review round 10 (PR 27 reviewer HOLD): the swap to today's date set the month day from the old date for "Twice a
  month" and for a stored day that differed from the anchor's day (it saved day 17, not today's 18). The swap now sets
  the month day from today for every new rule (never onto the second day of a twice-a-month rule, and never over a day
  the person changed), and choosing the stored rule again puts the stored month day back. The state table now also
  checks the month day next to the anchor. The Irregular repeat-step notice no longer points at a hidden date step.
- WHY: a date the person did not choose must not decide a weekday, a month day, or whether a check runs.
- Rule: a date the form put in a field is marked as such (`lentAnchor`); everything that restores or replaces a date
  asks whether the person typed it. An item with no next date lends its old date to no new repeat rule, whichever kind
  of "no next date" it is (one-time, irregular, ended). Every path to a saved schedule is validated, including steps an
  item skips in the form.
- Status: fixed, with a test for each that fails with its fix reverted. No schema, no stored-data change.

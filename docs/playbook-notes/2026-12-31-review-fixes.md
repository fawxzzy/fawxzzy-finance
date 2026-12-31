# Review fixes after Vault shipped (2026-12-31)

- WHAT: the seven findings of the post-ship screen review, fixed at their root.
  1. Cycle rows: a reserve (set-aside) line has no date, and `LineRow` prefixed every part of the sub line with ` · `, so it
     read "· saving for it". The parts are now built by `rowSubParts()` (`src/screens/cycle/describe.ts`) and joined, so a
     missing part never leaves a dangling separator.
  2. Edit a bill: the form asks for the NEXT due date and the review shows "Next date", but `scheduleFields()` prefilled the
     stored anchor, which is usually the first due date, long past. `rollAnchorForward()` (`src/screens/edit/draft.ts`)
     re-anchors a repeating schedule on its first date on or after today; a bill keeps the old anchor as its `start`, so it
     lands on exactly the same dates (proven against the old schedule; a candidate that a month-end or Feb 29 clamp would
     move is skipped). Same-class fix: a twice-a-month schedule with no stored days now prefills the domain defaults (1st
     and 15th), not the anchor's day.
  3. Tap targets: measured with getBoundingClientRect on the production build, every named control is already 44px tall.
     Not reproduced; no change.
  4. Contrast: light secondary ink and every placeholder now meet AA. Fixed in the kit (`--fx-subtle` light 100 99 94, light
     `::placeholder` uses it), consumed here by the kit pin.
  5. Menu "+": the header quick button appeared only while the menu was open and narrowed the title. "Add a bill or paycheck"
     is now the menu panel's first row, so the header holds only the toggle (and the kit reserves its quick slot for other
     apps).
  6. Sign-in "Welcome" weight: that page is FawxzzyWeb's account page (Auth Surface v2, weight 300 by design); not Finance.
  7. Light install and sign-in screens: re-captured.
- Kit pin: `github:fawxzzy/fawxzzy-app-kit#f47911b1834a74b6c7ffd68f51312fcc3dd8799d` (kit PR #4 head), lock `git+https`. Re-pin
  to the next release tag once that PR is merged and tagged.
- Rule: a sub line made of optional parts is built as an array and joined; never prefix a separator to a part.
- Rule: a form field labelled "next" must be prefilled from the schedule's next date, never the stored anchor.
- Failure Mode: review findings about size from screenshots; measure the box before filing (finding 3).
- Status: built, tests green; captures dark and light; live sign-in check is FawxzzyWeb's.

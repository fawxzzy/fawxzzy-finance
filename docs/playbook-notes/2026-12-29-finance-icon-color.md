# 2026-12-29 Finance icon and color on set-asides and paychecks

- WHAT: `Paycheck` and `SetAside` gain optional `icon` and `color` (same sets as a bill). New shared `src/ui/LookPicker.tsx` (the icon and color pickers, moved out of the bill form step, CSS now `src/ui/look-picker.css`) used by the bill and paycheck "look" step and the set-aside sheet; `BillBadge` now takes any item and an optional `fallback` color. Paychecks get a look step in the Add/Edit form and review rows. Badges show on Cycle rows (new `cycle/lineLook.ts`), the Calendar day list, a paycheck's own color on its Calendar diamond, the Set-asides list and the Accounts split (`SplitPart.setAsideId`). Set-aside sheet: "Add an account first" link is 44 px tall. SplitSheet draft updates are now functional (same stale-draft class as the picker rule).
- WHY: Spec: "set-aside icon and color", "Icon and color | No | Picked from a set; used on the calendar and list".
- Rule: every picker merges its patch with a functional update (`setDraft(d => ({ ...d, ...patch }))`); records stored without the fields still load; no migration (columns exist, docs/DATABASE.md note).
- Colour "None": for a paycheck or a set-aside, "None" means the accent colour (the badge fallback is `rgb(var(--fx-accent))`); a bill's "Automatic" is unchanged (a colour picked from its id).
- Status: UI and local storage only; no database, no deploy. Not checked on a real phone.

## Integration with the small fixes (PR #12)

- WHAT: merged `origin/main` (PR #12) into the branch. The set-aside sheet now uses the shared `.text-link` for "Add an account first" (the local `.sa-link` and `.sa-textlink` CSS is gone), and each hint (the "Moves to" link hint, "Taken from account", the "On" checkbox) sits outside its label, tied with `aria-describedby`; the "On" row keeps the whole-row tap target (`.sa-check label::after`, same as `.acc-check`). `LookPicker` describes both its groups with its hint. `a11y-rules.test.tsx` no longer has the `PENDING_OTHER_LANE` entry, forbids stale `setDraft({ ... })` in any screen, and checks the picker hint.
- WHY: PR #12 fixed 44 px links, hint-in-label and the stale draft update everywhere except this lane's files; the guard test named this file as pending.
- Rule: a link is `.text-link`, a hint is a sibling of its label with `aria-describedby`, a draft update is functional; the a11y test scans every `.tsx` so a new screen cannot reintroduce them.
- Status: UI only; no database, no deploy. Not checked on a real phone.
- Same-class sweep result: `LookPicker` icon/color buttons showed "Subscription" broken mid-word at 320 and 430 px (4 narrow columns); the grid minimum is now 92 px with tighter side padding, so labels stay on one line at 320/390/430 (checked in chromium and webkit emulation, not on a real phone).

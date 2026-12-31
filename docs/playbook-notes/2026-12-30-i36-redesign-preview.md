# 2026-12-30 Finance: redesign preview (i36), header drop-down menu vs bottom tabs

- WHAT (preview branch `preview/i36-redesign` only, not for merge as-is): main navigation has two variants on the same screens. `menu` (default): the shared app-kit header drop-down (`@fawxzzy/app-kit/menu`, `createAppMenu`, the pattern Mazer uses), every screen one row away, a quick "+" (Add a bill or paycheck) while open, content frozen behind it (`src/shell/MainMenu.tsx`, `MENU_ITEMS` in `src/shell/routes.tsx`). `tabs`: the current bottom tab bar. `?nav=tabs|menu` picks per visit, else `VITE_NAV`, default `menu` (`src/shell/nav.ts`). Child screens (Add, Edit, Everyday spending, Accounts, Set-asides) get a back link to their section in both variants. Sheets slide up and hold the kit scroll lock (`holdScrollLock()`). Every tappable class has a pressed (`:active`) state; hover only under `(hover: hover)`. The app loads kit `menu.css` and `fonts.css` (self-hosted Geist). `src/styles/install.css` now uses `var(--fx-font-sans)` and every injected colour falls back to a kit token (`--fx-canvas`, `--fx-accent`, `--fx-on-accent`); the install config contract (`--fx-base`, `--fx-ac`, `--fx-primary`, `--fx-text`, `--fx-on-primary`) is unchanged.
- Kit dependency: `package.json` points `@fawxzzy/app-kit` at `.preview/app-kit-preview-b7a34b0.tgz` (packed from kit branch `preview/i36-app-menu` b7a34b0). A real PR must wait for the kit release and use the github ref (`git+https`).
- WHY: brief i36 (2026-12-30): previews of Finance's redesign on the shared app blueprint, real app UI, open choices as short pick lists. Fitness replaced its own drop-down with a bottom tab bar on 2026-11-26 (Zac's decision); Mazer keeps a drop-down; so the nav choice is open.
- Rule: a pressed-state selector must name a class the screens really use; `src/ui/a11y-rules.test.tsx` checks whole class tokens (the first draft styled a `.chip` class that does not exist; `ed-chip` would have hidden it from a `\b` match).
- Status: source proof and emulated captures only. Real-phone feel (menu, back, sheet motion) is UNVERIFIED.

## Same-class sweep

| spot | file | same bug? | action |
| --- | --- | --- | --- |
| `.chip:active` (dead selector) | src/styles/app.css | yes | replaced by real tappable classes `.ed-choice`, `.text-link` |
| install font stack | src/styles/install.css | own font list instead of the kit token | `var(--fx-font-sans)` |
| install colours | src/styles/install.css | no kit fallback | each token falls back to the kit token |
| menu links vs 44px Link rule | src/ui/a11y-rules.test.tsx | new classes unknown to the rule | `fx-menu-item`, `fx-menu-quick-link` allowed (44px in kit menu.css) |
| in-page "Back to the cycle" on Spending | src/screens/SpendingScreen.tsx, spending/spending.css | yes (duplicates the header back link) | removed with its `.sp-back` CSS; SpendingScreen.test clicks the header "Back to Cycle" |
| "Back to Bills" button on the bill-not-found view | src/screens/EditScreen.tsx | yes (same name and target as the header back link) | removed; header back link stays |
| "Back to the Cycle" on page-not-found | src/screens/PlaceholderScreen.tsx | no (no header back link on an unknown route) | kept |
| "Back to this month/cycle/{noun}" | CalendarScreen, cycle/CycleNav, SummaryScreen | no (time jumps, not route back) | kept |
| regression guard | src/shell/nav.test.tsx | - | each child route (spending, accounts, setasides, bills/new, missing bill) has exactly one "Back to <section>" link and it is the header `.back-link` |
| "Test tools" button in the test banner | src/testmode/TestBanner.tsx | no (`.btn` min-height 44px; only the text is small; test mode only) | kept |
| menu panel see-through in WebKit (0.97 alpha + blurred backdrop) | app-kit src/menu/menu.css (kit 2c22893) | yes, kit-owned | panel made solid in the kit; tarball now .preview/app-kit-preview-2c22893.tgz; kit test guards it |

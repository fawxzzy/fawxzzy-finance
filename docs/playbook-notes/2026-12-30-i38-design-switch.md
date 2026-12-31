# 2026-12-30 Finance: design switch and tokenized surfaces (i38)

- WHAT (preview branch `preview/i36-redesign` only): Finance surfaces read the app-kit structural tokens (kit branch `preview/i36-app-menu` 9bf2caa, `.preview/app-kit-preview-9bf2caa.tgz`) instead of literals: card/control/chip/sheet radius (`--fx-shape-*`), row height/padding/gap, section gap, card border/background/blur, card/sheet elevation, heading and caption case/tracking, number style (`--fx-numeric`), title and big-number size, icon size/stroke (`.icon`), tone bars, bar height, the dock marker, sheet scrim/rise/easing/width, press scale/filter, and the calendar's 9px/10px labels (`--fx-text-3xs`/`--fx-text-2xs`). Every default equals the old literal, so the look is unchanged. `--fin-row-bg` is gone (now `--fx-card-bg`). `settings.css` read a token that never existed (`--fx-text-body`, fallback 1rem); it now reads `--fx-text-base` (1rem, same size).
- Design switch: `src/shell/design.ts` (`?design=<ledger|vault|paper|mono|bold>`, kept in sessionStorage `fin.design`, `?design=default` clears) loads the kit theme `@fawxzzy/app-kit/themes/<name>.css` plus the Finance overlay `src/styles/designs/<name>.css`, then sets `data-fx-design` on `<html>`. `data-theme` still means light/dark. `src/main.tsx` imports it only when `import.meta.env.DEV || VITE_TEST_MODE === '1'`, so production builds carry neither the code nor any design CSS (`scripts/test-mode-bundle.test.ts` checks both builds). Overlays hold only Finance-only rules; shared looks go in the kit file as tokens.
- WHY: brief i38 (2026-12-30): one shared mechanism before five parallel design workers (i39), "shared code in the kit, never copied CSS per app".
- Tests: `src/shell/design.test.ts` (param handling, no attribute or stylesheet without `?design=`, one loader and overlay per kit design, every `var(--fx-*)` Finance reads is declared, no px radius / bare easing / literal press / px font size in the nine themed files). Mutation-checked: an added `border-radius: 4px; transition: ... ease; var(--fx-nope)` fails two tests.
- Status: source proof plus emulated captures (default look compared with a pre-change baseline). Real-phone look UNVERIFIED.

## Same-class sweep (literals a design may want later; left as they are)

| spot | file | same bug? | action |
| --- | --- | --- | --- |
| native radio/checkbox boxes 22/24px | settings.css, spending.css, edit.css, accounts.css, setasides.css | partly (size is control, not icon) | left; a design wanting other sizes needs a kit `--fx-check-size` |
| calendar palette `--cal-*` hex | calendar.css | already local tokens | left; overlay may override |
| calendar rings 1.5px, today ring box-shadow | calendar.css | yes | left (overlay); small |
| paycheck diamond 2px radius | calendar.css | yes | now `--fin-cal-mark-radius` (overlay may override) |
| bill badge 50% radius, 1.5px ring | src/ui/bill-badge.css | no (a circle by design) | left |
| look-picker swatches 24px, 50% | src/ui/look-picker.css | no (circle swatches) | left |
| boot splash, install screen | src/styles/boot.css, install.css | out of scope (shared install flow) | left unthemed |

# i42 vault preview: one design, a preview-only default, paper's colour rules (2026-12-30, local preview branch)

- Decision (Zac's picks 2026-12-30): vault is the design, with paper's colour; dark is the default mode. The four other
  i39 designs (ledger, paper, mono, bold) are removed from this branch: loaders, overlays and kit theme files.
- Pattern: a preview build shows a design without a URL param through `VITE_DESIGN_DEFAULT=<name>` read in
  `src/shell/design.ts` (`previewDefault()`). That module only exists in dev/test builds (main.tsx gate), so a
  production build stays on the current look; `scripts/test-mode-bundle.test.ts` now builds production WITH
  `VITE_DESIGN_DEFAULT=vault` set and still finds no `data-fx-design`/`fin.design`. With a default set,
  `?design=default` stores a `default` sentinel so the current look stays reachable for comparison.
- Rule (paper's colour, enforced in `src/styles/designs/vault.css`): lime is never text (quiet buttons, links and the
  current tab are ink with a lime underline/highlighter); by day every lime mark carries an ink edge; gold is only the
  Cycle hero's coin badge and rim, never text (the hero figure is ink now).
- Shared fixes moved to the kit (app-kit `preview/i42-vault-kit`): header above the menu scrim, `--fx-elev-sunken`,
  menu icon-chip and current-row tokens. The overlay now reads them instead of styling kit classes with literals.
- `.app-title` gets `min-width: 0; max-width: 100%` in base `src/styles/app.css` (a flex item only ellipsizes when it
  may shrink), fixing long titles at 320px in every look; the per-design copy is gone.

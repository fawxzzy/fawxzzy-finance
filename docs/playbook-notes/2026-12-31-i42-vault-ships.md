# i42 Vault ships to production (2026-12-31)

- Decision (Zac 2026-12-31, "Looks good, ship it"): Vault (dark default, Paper daylight light) is the production look.
- Pattern: the one design is applied statically in `src/main.tsx` (`applyDesign('vault')` after `initTheme()`, kit theme file
  and `src/styles/designs/vault.css` imported statically) so there is no flash of base tokens. The preview-only switch
  (`src/shell/design.ts`, `?design=`, `VITE_DESIGN_DEFAULT`) is removed: with one design it was dead code, and it was the reason
  a production build would have shipped the OLD look (the prior bundle test asserted production has no `data-fx-design`).
- Failure Mode caught: a preview built behind a dev/test-only gate does not ship by merging. Before "ship it", build production
  and grep for the design attribute. `scripts/test-mode-bundle.test.ts` now asserts production contains `data-fx-design=vault`
  and the vault canvas token, and that no `fin.design` switch ships.
- Kit pin: `github:fawxzzy/fawxzzy-app-kit#v0.2.0` (tag on 37ddc12), lock rewritten to `git+https`; `.preview/*.tgz` removed.
- Known follow-ups: boot splash and manifest colours stay `#101010` (icon tile fill) vs Vault canvas `#0e0d0b`, visually
  indistinguishable; brand-kit-check still reports 16 pre-existing fails (brand.mjs, install/config.ts, boot.css, brand.css).

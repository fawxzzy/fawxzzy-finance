# 2026-12-30 Finance: icon v2 everywhere, lime theme

- WHAT: one pinned source (`brand/source/fawxzzy-finance-icon-v2.png`, 627 x 627, sha256 f8f48ea691e5c62d0da6b1d4e05d1931de6b8421ba7b757fc185330753ec8d92) feeds `npm run icons` (`scripts/brand.mjs`, `scripts/icon-canvas.mjs`, `scripts/render-icons.mjs`). The pipeline rebuilds the tile from a measured superellipse corner (r165, n2.45; tile x 14.5..611.5, y 12.5..612.5), then writes three 600 px masters (any: rounded tile with transparent corners; apple: opaque full-bleed fill; maskable: art inside the 0.40 circle) and shrinks them to every manifest icon, apple-touch icon, favicon, iOS startup image, the boot logo and the share card. `brand/icon-surfaces.json` lists each output with its sha256 and scale (max 0.8533, never above 1). The app theme moves from mint to the icon's lime (#b3ed37 dark, a darker lime ink in light) and gold (#c9900c) on fill #101010 (`src/styles/brand.css`, `src/install/config.ts`, manifest). The old source `fawxzzy-finance-logo-1254.png` is removed (in git history).
- WHY: Zac, 2026-12-30: "Replace the old logo with it everywhere ... Pull the theme colors from it (lime green replaces the earlier mint). It's only 627px and has its own rounded corners and transparent outside, so handle iOS masking and upscaling cleanly ... record any icon pipeline failures in Playbook too."
- Rule: measure every claimed property of a delivered asset before designing the pipeline, and keep a test that re-measures it. Never enlarge: `shrink()` refuses a scale above 1. Every apple-touch link points at an opaque file.
- Status: source proof plus emulated captures. The real iPhone home-screen icon and launch are UNVERIFIED (phone check).

## Same-class sweep

| spot | file | same bug? | action |
| --- | --- | --- | --- |
| BootScreen logo | src/ui/BootScreen.tsx | upscale (icon-192 at 96 css px on dpr 3); then blank offline (failure 18) | srcSet 2x 192, 3x 288 (both precached), from src/ui/appLogo.ts |
| install AppIcon | src/install/InstallScreen.tsx, src/install/config.ts | upscale; then blank offline (failure 18) | logoSrcSet = APP_LOGO_SRCSET |
| boot recovery logo | src/boot/BootRecovery.tsx (from PR 22) | upscale (icon-192, no srcSet) | APP_LOGO_SRC + APP_LOGO_SRCSET |
| install backdrop | src/styles/install.css | black behind the transparent corners | `background:#000` removed |
| boot mask | src/styles/boot.css | circle mask over a self-shaped tile | mask-image removed |
| apple-touch links | index.html | an "any" icon linked as apple-touch (black corners on iOS) | all point at opaque apple-touch-icon*.png; test |
| startup images | scripts/render-icons.mjs | logo at 40% of the short side upscaled on iPad 13 | 112 css px x dpr (max 336) |
| startup images | scripts/render-icons.mjs | palette quantizer: bytes differ Linux vs Windows (failure 17) | lossless RGB PNG; test refuses indexed PNGs |
| inline pre-JS splash | index.html (scripts/render-icons.mjs) | 224 px stored, 112 css shown: 1.5x upscale on dpr 3 | stored at 336; test |
| notification icon | src/sw.ts | icon-192 is scaled by the OS | no change (precached) |
| offline-unprecached-srcSet sweep (failure 18) | every image URL in src/**/*.{ts,tsx,css} outside tests + index.html `<img>` (scripts/shell-images.mjs) | only icon-384 (BootScreen, install config); icon-192, icon-288 precached; the inline splash is a data URI | test in scripts/sw-offline.test.ts fails on any shell image missing from the built sw.js (red with icon-384 4x) |
| head links | index.html favicon.ico / apple-touch-icon-167 / iOS launch images | not shell images: tab chrome, read by the OS at install/launch; favicon.ico is not in the precache glob | no change (by design, vite.config.ts) |

## Icon pipeline failures (for Playbook lessons)

1. A delivered-asset claim was false: "transparent outside" is opaque black (alpha 255 everywhere). Guard: a test pins the alpha stats.
2. The estimated corner "radius 134" was a circular-arc guess; the real corner is a superellipse r165 n2.45. Guard: the test re-fits the shape from edge crossings.
3. The old pipeline assumed a full-bleed square source on a flat background ("every raster opaque"). A tile-on-black source breaks that. Guard: source-shape assertions in the generator refuse a mismatch.
4. The measured fill (#101010) differed from an earlier estimate (#0d0f0d): a median depends on the sample set. Guard: the method is pinned in code and in the test.
5. A per-side rim model left a faint seam visible only when amplified. Guard: an amplified-view check plus a seam pixel test.
6. index.html linked icon-152.png (an "any" icon) as apple-touch-icon; with transparent corners iOS fills them black. Guard: every apple-touch link points at an opaque file (test).
7. The spec gate blocked the first dispatch: the brief had no Must-be-true block.
8. "Outside is pure black" was only approximately true: 45812 of 50759 outside pixels are exactly 0, with up to 6 levels of noise or shadow within 7 px of the edge. The first strict guard (<= 2 at d < -1.5) refused the source. Guard: the measured threshold is pinned (6 at d < -2.5).
9. Removing the rim against the fill model alone left a +0.8-level step at d = rimDepth (model biased near the edge). Fix: a per-angle baseline row. Guard: the sector seam test.
10. A 1 px edge blend left +-2.5 levels of noise (steep rim of 24 levels/px meets a corner model with 0.5-1 px rms error). Fix: EDGE_BLEND 3.
11. The old startup-image rule (logo at 40% of the short side) would upscale the 600 px master to 826 px on the iPad 13. Fix: 112 css px x dpr (max 336). Guard: `shrink()` refuses, the test checks scale <= 1.
12. The BootScreen showed icon-192 at 96 css px, which a dpr 3 phone upscales to 288 px. Fix: srcSet with 384 (replaced by a precached 288 in failure 18).
13. Tooling trap: PowerShell `[IO.File]` resolves relative paths against the process cwd, not the `cd` location, so a relative-path edit failed.
14. The any icons had a dark fringe on the top edge: the pinned top edge 12.5 is about 0.65 px outside the true edge (13.15), so rim row 0 averaged in black. Fix: `measureRim` returns a `drawn` table that is non-increasing inward from baseline 0. Guard: the "600 px master" test fails with 262 darker edge pixels when the fix is switched off.
15. The retired-colour leftover scan flagged a test file that names the old mint only to assert it is gone. Fix: the scan skips `*.test.ts(x)`.
16. The inline pre-JS splash logo was stored at 224 px (2x) but shown at 112 css px, so a dpr 3 iPhone upscaled it 1.5x. Found only by an emulated capture at dpr 3 (`naturalWidth 224 @ 112 css`); every file-level test passed. Fix: `BOOT_LOGO.size = SPLASH_CSS x MAX_DPR` (336 px). Guard: a test fails when the stored size is below display size x 3 (red at 224).
17. CI (Linux) failed "the committed files are those bytes" on `public/splash/ios-1320x2868.png` while every local run (Windows) passed: sharp's palette quantizer (libimagequant, `palette: true`) is deterministic per platform but not across platforms. The lossless outputs (icons, og image) matched on both. Fix: launch images are lossless RGB PNG (21 files, 2.76 MB total, under the 3 MB budget, not precached). Guard: a test fails when any generated PNG is indexed (colour type 3; red on the old code).
18. offline-unprecached-srcSet (reviewer P2 on PR #23): the fix for failure 12 added `/icon-384.png 4x` to the BootScreen and install srcSet, but `vite.config.ts` keeps icon-384 out of the precache and `src/sw.ts` has no image route, so on a dpr 3 phone OFFLINE the browser picked the 4x entry and the logo was blank (before, BootScreen used only the precached icon-192). Every file-level test passed. Fix: a 288 px rendition (`APP_LOGO_SIZE` = 96 css x dpr 3, shrunk from the any master, hashed in `brand/icon-surfaces.json`) is precached and the ONE srcSet (`src/ui/appLogo.ts`) is `icon-192 2x, icon-288 3x`, used by BootScreen, BootRecovery and the install screen. Precache: 10 entries, 770.76 KiB (was 9, 643 KiB; budget 900 KiB, test-pinned). Guard: `scripts/sw-offline.test.ts` scans every image URL the shell names (`scripts/shell-images.mjs`, src AND each srcSet entry) and fails when one is not in the built sw.js (red with the old 4x entry). Rule: a srcSet entry is a separate download; every one must be precached or offline breaks only at the dpr that picks it.

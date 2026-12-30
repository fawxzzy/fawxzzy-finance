# Fawxzzy Finance brand

The icon (v2) is a black fox head with lime-green eyes inside a glowing lime ring, holding a gold dollar coin, on its own rounded dark tile. It was provided by the owner on 2026-12-30 and replaces the earlier logo everywhere in this app: app icons, the manifest, the install screen, the loading and launch screens, and the theme colours (lime replaces the earlier mint).

## Source asset

- File: `brand/source/fawxzzy-finance-icon-v2.png`, committed byte-exact (outside `public/`, so it is neither deployed nor precached).
- sha256: `f8f48ea691e5c62d0da6b1d4e05d1931de6b8421ba7b757fc185330753ec8d92` (pinned in `scripts/brand.mjs` and `brand/icon-surfaces.json`; `scripts/render-icons.mjs` refuses any other file).
- PNG chunks: `IHDR`, `sRGB`, `pHYs`, `iDOT`, `eXIf` (resolution and pixel-size tags only), `IDAT`, `IEND`. No text chunk, nothing stripped.
- The earlier source `brand/source/fawxzzy-finance-logo-1254.png` (sha256 `c9b6d39a...c48219`) was removed from the tree; it stays in git history.

### What the file really is (measured, not assumed)

The delivery note said "627 px, own rounded corners, transparent outside". Measured with sharp (`scripts/brand-assets.test.mjs` re-measures every line below on each test run):

| Claim | Measured |
|---|---|
| 627 x 627 | True. RGBA, 8 bit. |
| Transparent outside | **False.** Alpha is 255 on every pixel. The outside is opaque black: more than 2.5 px outside the tile every channel is at most 6 (90 percent of those pixels are exactly 0; the rest is encoder noise and a faint shadow within 7 px of the edge). |
| Rounded corners | True, but the corner is a **superellipse** `|u|^n + |v|^n = 1` with extent 165 px and n = 2.45 (continuous curvature, like iOS), not a circular arc. The circular arc of the same extent misses the corner by about 7 px rms; the superellipse fits the edge crossings to about 0.8 px rms. |
| Tile position | Edges at x 14.5 .. 611.5, y 12.5 .. 612.5 (edge coordinates; pixel centres sit on integers). |
| Tile fill | Not flat: a soft vertical gradient (about 22 at the top to 9 at the bottom), median `#101010`. A light rim, about 16 px deep, runs along the tile edge. |

So "keep the transparent outside" was impossible (there is none), and cropping the tile out of the black would have shipped black corners. The pipeline rebuilds the tile instead (`scripts/icon-canvas.mjs`):

1. **Fill model**: a cubic in x and y per channel, fitted on art-free interior pixels.
2. **Rim**: measured per half degree of angle and per px of depth, relative to a baseline row just inside it, so removing it leaves no step (a sector seam test guards this).
3. **Full-bleed canvas**: inside the tile the source minus its rim, outside it the fill model, blended over the outer 3 px. No black, no rim.
4. **Any tile**: the full-bleed canvas cut to a new superellipse tile at the square's edge, the rim redrawn along it (made non-increasing inward, so the edge is never darker than the fill), alpha from the exact tile coverage (4 x 4 supersampled).

Every master maps one source pixel to one master pixel; outputs are only ever shrunk (`shrink()` refuses to enlarge; the largest scale is 512 / 600 = 0.853 for the 512 icon and the share image).

## Palette

Measured on the source (medians of the saturated pixels with saturation and value above 0.5; the test re-measures them). The constants live in `scripts/brand.mjs` (`BRAND`).

| Role | Hex | Where it comes from / where it is used |
|---|---|---|
| Tile fill | `#101010` | Median of the interior pixels the fill model accepts. `theme_color`, `background_color`, the inline splash, launch images, install screen base. |
| Lime | `#b3ed37` | Median of hue 70-89 (the ring and eyes). Dark-theme accent, install screen accent. |
| Lime bright | `#bdf83c` | Same hue, value above 0.9 (the ring core). Glows. |
| Lime deep | `#7ea727` | Darker lime for dark-theme `accent-strong`. |
| Lime ink | `#58741b` | Darker lime for the light theme, where lime itself is 1.29:1 on the canvas. |
| Lime ink strong | `#455b15` | Light-theme `accent-strong`. |
| Gold | `#c9900c` | Median of hue 30-49 (the coin). Money highlights, dark surfaces only (2.59:1 on the light canvas). |

The ink and deep shades keep the lime's hue within 5 degrees (tested). The earlier mint `#80f8c8`, gold `#ba8f3e` and background `#060809` are retired; a test fails if any comes back in `src/`, the manifest or `index.html`.

### Theme

`src/styles/brand.css` overrides only the values of the `@fawxzzy/app-kit` tokens (same selectors as the kit's `tokens.css`, imported right after it in `src/main.tsx`): dark `--fx-accent` lime, `--fx-accent-strong` lime deep, `--fx-on-accent` near-black, `--fx-glow` lime bright; light `--fx-accent` lime ink, `--fx-accent-strong` lime ink strong, `--fx-on-accent` white. Every existing `rgb(var(--fx-accent))` fill follows. The install screen reads its own config (`src/install/config.ts`) and is always dark.

### Contrast (WCAG 2; tested: 4.5:1 text, 3:1 UI)

| Pair | Ratio |
|---|---|
| Dark: lime on canvas `10 10 12` | 14.21 |
| Dark: lime on canvas-deep | 14.57 |
| Dark: near-black text on a lime fill | 14.21 |
| Dark: lime deep on canvas | 7.01 |
| Dark: gold on canvas / on the tile fill | 7.04 / 6.78 |
| Install: lime on the tile fill | 13.67 |
| Light: lime ink on canvas `246 246 243` | 4.94 |
| Light: lime ink on canvas-deep | 4.51 |
| Light: white text on a lime-ink fill | 5.34 |
| Light: lime ink strong on canvas | 7.03 |
| Light: lime on canvas (why it is not used) | 1.29 |

## Generated files

Everything below is rendered from the source by one deterministic script. Never edit these by hand.

```
npm run icons            # write public/**, brand/icon-surfaces.json and the generated blocks of index.html
npm run icons -- --check # render in memory and fail if a file on disk differs
```

`brand/icon-surfaces.json` lists every surface with its path, size, sha256 and derivation (master and scale), plus the masters and the maskable art circle. The tests check every sha256 against the file on disk and every scale against 1.

| Output | Master | Notes |
|---|---|---|
| `public/icon-{48,72,96,128,144,152,192,256,384,512}.png` | any (RGBA 600) | Manifest `any`. The rounded tile with transparent corners and the rim redrawn along the edge, so no dark fringe on any background. |
| `public/icon-288.png` | any (RGBA 600) | Not in the manifest: the in-app logo's 3x entry (96 css px x dpr 3), precached with icon-192. |
| `public/icon-maskable-{192,512}.png` | maskable (RGB 744) | Manifest `maskable`. Opaque full-bleed fill; the art's enclosing circle is centred at 0.385 x width, inside the 0.40 safe circle. |
| `public/apple-touch-icon.png` (180), `apple-touch-icon-167.png`, `apple-touch-icon-152.png` | apple (RGB 600) | Opaque, full-bleed (the fill reaches every corner): iOS applies its own mask and fills transparency with black. |
| `public/favicon.ico` (16, 32, 48), `favicon-16.png`, `favicon-32.png` | any | The whole tile (a tighter crop cut the ring or the coin). |
| `public/og-image.png` | any | 1200 x 630: the fill with a lime glow and the any icon at 512. |
| `public/splash/ios-<w>x<h>.png` | any | 21 portrait iOS launch images: the fill and the any icon at 112 css px x dpr (at most 336 px, so never enlarged). Lossless RGB PNG, never palette: the quantizer gives different bytes on Linux CI than on Windows. Not precached. |
| `index.html` blocks | any | The inline pre-JS splash logo (336 px WebP data URI = 112 css px x dpr 3, at most 30 KB) and the `apple-touch-startup-image` links. |

In the app: `src/ui/BootScreen.tsx` (loading, also while the account loads), `src/boot/BootRecovery.tsx` and the install screen show `/icon-192.png` with the one `srcSet` in `src/ui/appLogo.ts` (`/icon-192.png 2x, /icon-288.png 3x`), so the 96 css px logo is not enlarged on a dpr 3 phone. `public/icon-288.png` (`APP_LOGO_SIZE` in `scripts/brand.mjs`) is not a manifest size; it exists for this srcSet. Both files are precached so the logo also shows offline; `scripts/sw-offline.test.ts` fails when any image the shell names is not precached.

## Rules

- One source, one script: change the icon only by replacing the source, its hash in `scripts/brand.mjs` and this file together, re-measuring the shape constants, and running `npm run icons`. No SVG logo, no hand-edited icon.
- Never enlarge: every output is a shrink of a 1:1 master.
- Any icons carry their own transparent corners; apple-touch and maskable icons are opaque full-bleed.
- Lime means interactive or in focus; gold stays rare and on dark surfaces.

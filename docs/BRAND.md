# Fawxzzy Finance brand

The logo is a black fox with mint-green eyes holding a gold dollar coin in its mouth, inside a glowing mint ring, on near-black. It was provided by the owner on 2026-12-29. It is the app icon and the image everywhere inside this app. The look of the screens (black background, mint glow accent, gold for money highlights) follows from it; screen theming itself is a separate change and reads the constants below.

## Palette

Measured on the source image with sharp (not picked by eye). The constants live in `scripts/brand.mjs`; a test re-measures the background and fails if they drift.

| Role | Hex | Where it comes from |
|---|---|---|
| Background | `#060809` | Median of the border pixels (they carry about +-2 levels of noise). Also `theme_color`, `background_color`, the splash and every icon background. |
| Mint accent | `#80f8c8` | Ring and outline core (ring peak pixels run `#7afac5` to `#89fbce`). Interactive and focus colour. The glow is this colour fading to the background over about 40 px. |
| Gold | `#ba8f3e` | Coin mean (bright `#b89040`, face about `#99702e`, rim about `#57340b`). Reserved for headline money figures: rare on purpose. |
| Fox grey | about `#585858` to `#707070` | Cheek and brow markings. Not a UI colour. |

Rules: mint means interactive or in focus; gold stays rare; success, warning and danger colours must stay distinguishable from mint and gold. Do not recolour from memory: read this table.

## Source asset

- File: `brand/source/fawxzzy-finance-logo-1254.png`, 1254 x 1254, 8-bit RGB, no alpha.
- sha256: `c9b6d39a0b500f38883a839e40b300056b8be88e3ed209e51f8d7502e1c48219` (pinned in `scripts/brand.mjs` and tested).
- It is committed byte-exact. Its PNG chunks were inspected: colour space (`sRGB`), resolution (`pHYs`), an Apple decode hint (`iDOT`) and a 132-byte `eXIf` block that holds only resolution and pixel-size tags. There is no text chunk and no personal or tool data, so nothing was stripped and the hash above is the original file's hash. The test lists the allowed chunk types, so a different file with metadata cannot replace it unnoticed.
- It is not an SVG and is not traced into one: a raster cannot honestly be traced.

## Generated files

Everything below is rendered from the source by one deterministic script. Never edit these by hand.

```
npm run icons            # write public/** and refresh the generated blocks of index.html
npm run icons -- --check # render in memory and fail if a file on disk differs (same machine)
```

| Output | Notes |
|---|---|
| `public/icon-{48,72,96,128,144,152,192,256,384,512}.png` | Manifest icons, purpose `any`. The whole logo, full bleed, opaque. |
| `public/icon-maskable-{192,512}.png` | Purpose `maskable`. The whole logo scaled to fit the central circle (radius 0.4 x width) on the background colour; a test measures the farthest picture pixel. |
| `public/apple-touch-icon.png` (180), `public/icon-152.png`, `public/apple-touch-icon-167.png` | iOS home-screen icons, opaque (iOS fills transparency with black). |
| `public/favicon.ico` (16, 32, 48, PNG entries), `favicon-16.png`, `favicon-32.png` | Crop of the central 960 px so the fox stays readable when tiny. |
| `public/og-image.png` | 1200 x 630 share image: the logo centred with a soft mint glow. |
| `public/splash/ios-<w>x<h>.png` | iOS standalone launch images (portrait, 21 sizes): background plus the logo at 40 percent of the short side. Not in the service-worker precache: the OS fetches them at launch. |
| `index.html` blocks | The inline pre-JS splash logo (a 224 px WebP as a data URI, at most 15 KB) and the `apple-touch-startup-image` links. |

The in-app loading state is `src/ui/BootScreen.tsx` (role `status`, name "Loading"): it shows `/icon-192.png`, which is precached, so it works offline.

## Rules

- No SVG logo, no second copy of the logo, no hand-edited icon. Change the source, its hash in `scripts/brand.mjs` and this file together, then run `npm run icons`.
- Every raster is opaque and its corners sit within 3 levels of the background (tested).
- Backgrounds that must match the logo's (splash, launch images, theme colour) use `#060809`.
- The source stays outside `public/` so it is not deployed or precached.

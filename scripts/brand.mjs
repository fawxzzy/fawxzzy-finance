// Brand constants for Fawxzzy Finance. One place: the icon generator, the tests and docs/BRAND.md read these.
// Every value was measured on the source icon (docs/BRAND.md says how, scripts/brand-assets.test.mjs re-measures
// them); change them only with a new source asset.

/** The owner-provided icon v2, committed byte-exact. Its sha256 is pinned here and in docs/BRAND.md. */
export const SOURCE_PATH = 'brand/source/fawxzzy-finance-icon-v2.png';
export const SOURCE_SHA256 = 'f8f48ea691e5c62d0da6b1d4e05d1931de6b8421ba7b757fc185330753ec8d92';
export const SOURCE_SIZE = 627;

/**
 * What the file really is (measured, not what the delivery note said): a rounded dark tile on OPAQUE pure black.
 * RGBA, but alpha is 255 on every pixel, so there is no transparent outside to keep. The tile edge (edge coordinates:
 * pixel centres sit on integers) and its corner shape: a superellipse |u|^n + |v|^n = 1 of extent `radius`, not a
 * circular arc (a circle fits the corner with a 3-6 px error; this model fits it to 0.55-0.96 px rms).
 */
export const SOURCE_SHAPE = {
  channels: 4,
  opaque: true,
  // more than 2.5 px outside the tile every channel is <= 6 (90 percent of those pixels are exactly 0; the rest is
  // encoder noise and a faint shadow within 7 px of the edge)
  outsideMaxLevel: 6,
  tile: { left: 14.5, top: 12.5, right: 611.5, bottom: 612.5, radius: 165, exponent: 2.45 },
};
/** The light rim along the tile edge fades into the fill within this many px; measured and re-drawn by the pipeline. */
export const RIM_DEPTH = 16;

/** Square master crop shared by the "any" and apple-touch icons: 600 source px, starting at (13, 13). */
export const MASTER_CROP = { left: 13, top: 13, size: 600 };
/** The "any" icons' own tile inside that crop: the source tile edge moved to the crop edge, same corner shape. */
export const ANY_TILE = { left: -0.5, top: -0.5, right: 599.5, bottom: 599.5, radius: (165 * 600) / 597, exponent: 2.45 };

export const BRAND = {
  /** The tile's own fill: median of the art-free interior pixels the fill model accepts (it is a soft vertical
   * gradient, about 22 at the top to 9 at the bottom). theme_color, background_color, splash and share backgrounds. */
  bg: '#101010',
  bgRgb: [16, 16, 16],
  /** Ring, outline and eyes: median of the saturated (s > 0.5, v > 0.5) pixels with hue 70-89 degrees. Accent on dark. */
  lime: '#b3ed37',
  limeRgb: [179, 237, 55],
  /** The same pixels with v > 0.9: the ring's bright core. Used for the glow. */
  limeBright: '#bdf83c',
  limeBrightRgb: [189, 248, 60],
  /** Lime scaled down (same hue and saturation) to the first value with >= 4.8:1 on the light canvas and under white
   * text: the accent in the light theme, where lime itself is 1.29:1 and unreadable. */
  limeInk: '#58741b',
  limeInkRgb: [88, 116, 27],
  /** Same scale, >= 7:1 on the light canvas: light-theme accent-strong. */
  limeInkStrong: '#455b15',
  limeInkStrongRgb: [69, 91, 21],
  /** Same scale, the last value still >= 7:1 on the dark canvas: dark-theme accent-strong. */
  limeDeep: '#7ea727',
  limeDeepRgb: [126, 167, 39],
  /** Coin: median of the saturated pixels with hue 30-49 degrees. Dark surfaces only (2.59:1 on the light canvas). */
  gold: '#c9900c',
  goldRgb: [201, 144, 12],
};

/** Colours the previous logo used; nothing in src/, public/ or index.html may carry them any more (test). */
export const RETIRED_COLOURS = ['#80f8c8', '#ba8f3e', '#060809', '128, 248, 200', '128 248 200', '186, 143, 62', '186 143 62'];

/** Square sizes listed in the manifest with purpose "any" (transparent rounded corners). */
export const ANY_SIZES = [48, 72, 96, 128, 144, 152, 192, 256, 384, 512];
export const MASKABLE_SIZES = [192, 512];
export const FAVICON_SIZES = [16, 32, 48];
/** Opaque full-bleed: iOS rounds the corners itself and paints any transparency black. */
export const APPLE_TOUCH_SIZES = [152, 167, 180];
export const appleTouchFile = (size) => (size === 180 ? 'apple-touch-icon.png' : `apple-touch-icon-${size}.png`);

/** Maskable icons keep every visible pixel inside the central circle of this radius (times the width). */
export const SAFE_RADIUS = 0.4;
/** The generator sizes the maskable canvas so the art's enclosing circle has this radius (times the width). */
export const MASKABLE_ART_RADIUS = 0.385;
/** A pixel counts as art when its 5 x 5 mean differs from the fill by more than this (levels, any channel). */
export const ART_THRESHOLD = 12;

export const OG_SIZE = { width: 1200, height: 630 };
export const OG_ICON = 512;
/** The inline pre-JS splash logo and the iOS launch images: displayed at 112 css px. */
export const SPLASH_CSS = 112;
/** Largest device pixel ratio served (every current iPhone is 3). An inline logo stored below SPLASH_CSS x this is upscaled. */
export const MAX_DPR = 3;
/** The inline logo is stored at SPLASH_CSS x MAX_DPR (336 px), so a dpr 3 phone never upscales it (was 224 px = 1.5x upscale). */
export const BOOT_LOGO = { size: SPLASH_CSS * MAX_DPR, quality: 88, maxBytes: 30 * 1024 };
/**
 * The in-app logo (loading state, boot recovery, install screen) is at most 96 css px. It is served as icon-192 (2x)
 * plus this rendition at APP_LOGO_CSS x MAX_DPR (3x), and both are precached (vite.config.ts), so a dpr 3 phone gets an
 * exact-size logo that also shows OFFLINE (failure 18: a 4x icon-384 srcSet entry was not precached, so the logo went
 * blank offline on dpr 3). Not a manifest size: the shell is its only user.
 */
export const APP_LOGO_CSS = 96;
export const APP_LOGO_SIZE = APP_LOGO_CSS * MAX_DPR;

/**
 * iOS standalone launch images (portrait). CSS pixel size and device pixel ratio; the file is (w*dpr) x (h*dpr).
 * Devices with the same size share one file. iPhone SE (1st gen) and older are not listed.
 */
export const STARTUP_DEVICES = [
  { w: 440, h: 956, dpr: 3 }, // iPhone 16 Pro Max, 17 Pro Max
  { w: 420, h: 912, dpr: 3 }, // iPhone Air
  { w: 402, h: 874, dpr: 3 }, // iPhone 16 Pro, 17, 17 Pro
  { w: 430, h: 932, dpr: 3 }, // iPhone 14 Pro Max, 15 Plus, 15 Pro Max, 16 Plus
  { w: 393, h: 852, dpr: 3 }, // iPhone 14 Pro, 15, 15 Pro, 16
  { w: 428, h: 926, dpr: 3 }, // iPhone 12 Pro Max, 13 Pro Max, 14 Plus
  { w: 390, h: 844, dpr: 3 }, // iPhone 12, 12 Pro, 13, 13 Pro, 14
  { w: 414, h: 896, dpr: 3 }, // iPhone XS Max, 11 Pro Max
  { w: 414, h: 896, dpr: 2 }, // iPhone XR, 11
  { w: 375, h: 812, dpr: 3 }, // iPhone X, XS, 11 Pro, 12 mini, 13 mini
  { w: 414, h: 736, dpr: 3 }, // iPhone 6 Plus, 7 Plus, 8 Plus
  { w: 375, h: 667, dpr: 2 }, // iPhone 6, 7, 8, SE (2nd and 3rd gen)
  { w: 1032, h: 1376, dpr: 2 }, // iPad Pro 13 inch (M4)
  { w: 1024, h: 1366, dpr: 2 }, // iPad Pro 12.9 inch
  { w: 834, h: 1210, dpr: 2 }, // iPad Pro 11 inch (M4)
  { w: 834, h: 1194, dpr: 2 }, // iPad Pro 11 inch
  { w: 834, h: 1112, dpr: 2 }, // iPad Pro 10.5 inch, iPad Air (3rd gen)
  { w: 820, h: 1180, dpr: 2 }, // iPad Air (4th, 5th gen), iPad (10th gen)
  { w: 810, h: 1080, dpr: 2 }, // iPad (7th, 8th, 9th gen)
  { w: 768, h: 1024, dpr: 2 }, // iPad (6th gen), iPad mini (5th gen), iPad Air 2
  { w: 744, h: 1133, dpr: 2 }, // iPad mini (6th gen)
];

export function startupFileName({ w, h, dpr }) {
  return `splash/ios-${w * dpr}x${h * dpr}.png`;
}

export function startupMedia({ w, h, dpr }) {
  return `(device-width: ${w}px) and (device-height: ${h}px) and (-webkit-device-pixel-ratio: ${dpr}) and (orientation: portrait)`;
}

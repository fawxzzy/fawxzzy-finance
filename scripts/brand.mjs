// Brand constants for Fawxzzy Finance. One place: the icon generator, the tests and docs/BRAND.md read these.
// Values were measured on the source logo (docs/BRAND.md says how); change them only with a new source asset.

/** The owner-provided logo, committed byte-exact. Its sha256 is pinned here and in docs/BRAND.md. */
export const SOURCE_PATH = 'brand/source/fawxzzy-finance-logo-1254.png';
export const SOURCE_SHA256 = 'c9b6d39a0b500f38883a839e40b300056b8be88e3ed209e51f8d7502e1c48219';
export const SOURCE_SIZE = 1254;

export const BRAND = {
  /** Median of the logo's border pixels (it carries +-2 levels of noise around this). */
  bg: '#060809',
  bgRgb: [6, 8, 9],
  /** Ring, outline and eye core. Interactive and focus colour; the glow is this colour fading out. */
  mint: '#80f8c8',
  mintRgb: [128, 248, 200],
  /** Coin mean. Reserved for headline money figures. */
  gold: '#ba8f3e',
  goldRgb: [186, 143, 62],
};

/** Square sizes listed in the manifest with purpose "any". */
export const ANY_SIZES = [48, 72, 96, 128, 144, 152, 192, 256, 384, 512];
export const MASKABLE_SIZES = [192, 512];
export const FAVICON_SIZES = [16, 32, 48];
export const APPLE_TOUCH_SIZES = [152, 167, 180];

/** Maskable icons keep every visible pixel inside the central circle of this radius (times the width). */
export const SAFE_RADIUS = 0.4;
/** A pixel counts as picture (not background) when a channel differs from the background by more than this. */
export const CONTENT_THRESHOLD = 4;

/** Favicons crop the empty margin so the fox stays readable at 16 px: a centred square of this side, in source px. */
export const FAVICON_CROP = { left: 147, top: 150, size: 960 };

export const OG_SIZE = { width: 1200, height: 630 };
/** The inline pre-JS splash logo: displayed at 112 css px, stored at 2x. */
export const BOOT_LOGO = { size: 224, quality: 82, maxBytes: 15 * 1024 };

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

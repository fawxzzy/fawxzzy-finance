// @vitest-environment node
// The brand assets: the pinned icon v2 source (re-measured here, not trusted), the deterministic generator, every
// shipped icon, the theme colours and their contrast, the manifest and index.html. docs/BRAND.md explains the numbers.
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import sharp from 'sharp';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  ANY_SIZES,
  APPLE_TOUCH_SIZES,
  ART_THRESHOLD,
  BOOT_LOGO,
  BRAND,
  FAVICON_SIZES,
  MASKABLE_ART_RADIUS,
  MASKABLE_SIZES,
  MASTER_CROP,
  MAX_DPR,
  RETIRED_COLOURS,
  RIM_DEPTH,
  SAFE_RADIUS,
  SOURCE_PATH,
  SOURCE_SHA256,
  SOURCE_SHAPE,
  SOURCE_SIZE,
  SPLASH_CSS,
  STARTUP_DEVICES,
  appleTouchFile,
  startupFileName,
  startupMedia,
} from './brand.mjs';
import { convexHull, enclosingCircle, fillAt, lumaOf, tileDistance } from './icon-canvas.mjs';
import { STARTUP_END, STARTUP_START, SURFACES_PATH, buildIco, buildMasters, readSource, renderAll, startupLinks } from './render-icons.mjs';

const root = join(import.meta.dirname, '..');
const read = (path) => readFileSync(join(root, path));
const text = (path) => readFileSync(join(root, path), 'utf8');
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const hex = (rgb) => `#${rgb.map((v) => v.toString(16).padStart(2, '0')).join('')}`;
const sha256 = (buffer) => createHash('sha256').update(buffer).digest('hex');
const median = (values) => [...values].sort((a, b) => a - b)[values.length >> 1];

async function pixels(path) {
  const { data, info } = await sharp(read(path)).raw().toBuffer({ resolveWithObject: true });
  return { data, width: info.width, height: info.height, channels: info.channels };
}

function hsv(r, g, b) {
  const mx = Math.max(r, g, b);
  const d = mx - Math.min(r, g, b);
  let h = 0;
  if (d) {
    if (mx === r) h = ((g - b) / d) % 6;
    else if (mx === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h *= 60;
    if (h < 0) h += 360;
  }
  return [h, mx ? d / mx : 0, mx / 255];
}

/** WCAG 2 contrast ratio of two sRGB triplets. */
function contrast(a, b) {
  const lum = (rgb) => {
    const [r, g, bl] = rgb.map((v) => {
      const c = v / 255;
      return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [hi, lo] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (hi + 0.05) / (lo + 0.05);
}

/** Where the luma along a scan line first crosses half of the rim's peak: the edge, to a fraction of a pixel. */
function edgeCrossing(get, n) {
  let start = -1;
  for (let i = 0; i < n; i += 1) {
    if (get(i) > 8) {
      start = i;
      break;
    }
  }
  if (start < 0) return null;
  let peak = 0;
  for (let i = start; i < Math.min(n, start + 6); i += 1) peak = Math.max(peak, get(i));
  const level = peak / 2;
  for (let i = Math.max(1, start - 4); i < n; i += 1) {
    if (get(i) >= level) return i - 1 + (level - get(i - 1)) / (get(i) - get(i - 1));
  }
  return null;
}

// ---------------------------------------------------------------- the source

describe('the pinned source (icon v2), measured: what the file really is', () => {
  let rgba;
  let rgb;
  const W = SOURCE_SIZE;
  beforeAll(async () => {
    rgba = (await sharp(read(SOURCE_PATH)).ensureAlpha().raw().toBuffer()).valueOf();
    rgb = await sharp(read(SOURCE_PATH)).removeAlpha().raw().toBuffer();
  });

  it('is committed byte-exact with its sha256 pinned in scripts/brand.mjs, docs/BRAND.md and brand/icon-surfaces.json', () => {
    expect(sha256(read(SOURCE_PATH))).toBe(SOURCE_SHA256);
    expect(text('docs/BRAND.md')).toContain(SOURCE_SHA256);
    expect(JSON.parse(text(SURFACES_PATH)).source.sha256).toBe(SOURCE_SHA256);
  });

  it('is 627 x 627 RGBA, but every pixel is opaque: there is no transparent outside to keep', async () => {
    const meta = await sharp(read(SOURCE_PATH)).metadata();
    expect([meta.width, meta.height, meta.channels, meta.hasAlpha]).toEqual([SOURCE_SIZE, SOURCE_SIZE, SOURCE_SHAPE.channels, true]);
    let transparent = 0;
    for (let i = 3; i < rgba.length; i += 4) if (rgba[i] !== 255) transparent += 1;
    expect(transparent).toBe(0);
    expect(SOURCE_SHAPE.opaque).toBe(true);
  });

  it('is black outside its tile (every channel <= the pinned noise level more than 2.5 px outside)', () => {
    let outside = 0;
    let worst = 0;
    for (let y = 0; y < W; y += 1) {
      for (let x = 0; x < W; x += 1) {
        if (tileDistance(x, y, SOURCE_SHAPE.tile) >= -2.5) continue;
        const i = (y * W + x) * 3;
        outside += 1;
        worst = Math.max(worst, rgb[i], rgb[i + 1], rgb[i + 2]);
      }
    }
    expect(outside).toBeGreaterThan(40_000);
    expect(worst).toBeLessThanOrEqual(SOURCE_SHAPE.outsideMaxLevel);
  });

  it('has the pinned tile edges and a superellipse corner (re-fitted from the edge crossings, not a circular arc)', () => {
    const L = (x, y) => {
      const i = (y * W + x) * 3;
      return lumaOf(rgb[i], rgb[i + 1], rgb[i + 2]);
    };
    const points = [];
    for (let k = 0; k < W; k += 1) {
      const l = edgeCrossing((i) => L(i, k), W);
      if (l !== null && l < 200) points.push([l, k, 'left']);
      const r = edgeCrossing((i) => L(W - 1 - i, k), W);
      if (r !== null && r < 200) points.push([W - 1 - r, k, 'right']);
      const t = edgeCrossing((i) => L(k, i), W);
      if (t !== null && t < 200) points.push([k, t, 'top']);
      const b = edgeCrossing((i) => L(k, W - 1 - i), W);
      if (b !== null && b < 200) points.push([k, W - 1 - b, 'bottom']);
    }
    expect(points.length).toBeGreaterThan(2000);
    const { tile } = SOURCE_SHAPE;
    const rms = (list, shape) => Math.sqrt(list.reduce((s, [x, y]) => s + tileDistance(x, y, shape) ** 2, 0) / list.length);
    expect(rms(points, tile)).toBeLessThan(1.2);
    const corner = points.filter(([x, y]) => Math.min(x - tile.left, tile.right - x) < tile.radius && Math.min(y - tile.top, tile.bottom - y) < tile.radius);
    expect(corner.length).toBeGreaterThan(1000);
    expect(rms(corner, tile)).toBeLessThan(1.2);
    // the same extent as a circular arc misses the corner by several px: the corner really is a superellipse
    expect(rms(corner, { ...tile, exponent: 2 })).toBeGreaterThan(3);
    for (const [side, pinned] of [['left', tile.left], ['right', tile.right], ['top', tile.top], ['bottom', tile.bottom]]) {
      const mid = points.filter((p) => p[2] === side && (side === 'left' || side === 'right' ? p[1] : p[0]) > 250 && (side === 'left' || side === 'right' ? p[1] : p[0]) < 380);
      const edge = median(mid.map((p) => (side === 'left' || side === 'right' ? p[0] : p[1])));
      expect(Math.abs(edge - pinned), side).toBeLessThan(1);
    }
  });

  it('has the palette the brand constants pin (medians of the saturated lime and gold pixels)', () => {
    const sets = { lime: [[], [], []], limeBright: [[], [], []], gold: [[], [], []] };
    for (let i = 0; i < rgb.length; i += 3) {
      const [h, s, v] = hsv(rgb[i], rgb[i + 1], rgb[i + 2]);
      if (s <= 0.5 || v <= 0.5) continue;
      const push = (set) => [0, 1, 2].forEach((c) => set[c].push(rgb[i + c]));
      if (h >= 70 && h < 90) push(sets.lime);
      if (h >= 70 && h < 90 && v > 0.9) push(sets.limeBright);
      if (h >= 30 && h < 50) push(sets.gold);
    }
    expect(sets.lime[0].length).toBeGreaterThan(5000);
    expect(sets.gold[0].length).toBeGreaterThan(5000);
    expect(sets.lime.map(median)).toEqual(BRAND.limeRgb);
    expect(sets.limeBright.map(median)).toEqual(BRAND.limeBrightRgb);
    expect(sets.gold.map(median)).toEqual(BRAND.goldRgb);
    for (const key of ['bg', 'lime', 'limeBright', 'limeInk', 'limeInkStrong', 'limeDeep', 'gold']) expect(hex(BRAND[`${key}Rgb`]), key).toBe(BRAND[key]);
  });

  it('has the tile fill the brand pins (median of the interior pixels the fill model accepts)', async () => {
    const { fill, rim } = await buildMasters(await readSource());
    const { tile } = SOURCE_SHAPE;
    const accepted = [[], [], []];
    for (let y = 0; y < W; y += 2) {
      for (let x = 0; x < W; x += 2) {
        if (tileDistance(x, y, tile) < RIM_DEPTH) continue;
        const i = (y * W + x) * 3;
        const m = fill.at(x, y);
        if ([0, 1, 2].some((c) => Math.abs(rgb[i + c] - m[c]) > 4)) continue;
        for (let c = 0; c < 3; c += 1) accepted[c].push(rgb[i + c]);
      }
    }
    expect(accepted[0].length).toBeGreaterThan(20_000);
    expect(accepted.map(median)).toEqual(BRAND.bgRgb);
    expect(typeof fillAt(fill, rim, 300, 300)[0]).toBe('number');
  }, 60_000);

  it('carries no text chunk and no metadata beyond colour space, resolution and Exif geometry', () => {
    const buffer = read(SOURCE_PATH);
    expect(buffer.subarray(0, 8).equals(PNG_SIGNATURE)).toBe(true);
    const chunks = [];
    for (let at = 8; at < buffer.length; ) {
      chunks.push(buffer.toString('latin1', at + 4, at + 8));
      at += 12 + buffer.readUInt32BE(at);
    }
    for (const type of new Set(chunks)) expect(['IHDR', 'sRGB', 'eXIf', 'pHYs', 'iDOT', 'IDAT', 'IEND']).toContain(type);
    const exifAt = buffer.indexOf('eXIf');
    if (exifAt > 0) {
      const exif = buffer.subarray(exifAt + 4, exifAt + 4 + buffer.readUInt32BE(exifAt - 4));
      expect(exif.length).toBeLessThan(200);
      expect(exif.toString('latin1')).not.toMatch(/[A-Za-z]{4,}/);
    }
  });
});

// ---------------------------------------------------------------- the generator

describe('the generator', () => {
  let first;
  let second;
  beforeAll(async () => {
    [first, second] = await Promise.all([renderAll(), renderAll()]);
  }, 240_000);

  it('gives byte-identical files when run twice, and the committed files are those bytes', () => {
    expect([...second.files.keys()]).toEqual([...first.files.keys()]);
    for (const [path, data] of first.files) {
      expect(second.files.get(path)?.equals(data), path).toBe(true);
      expect(read(path).equals(data), `${path} is stale: run npm run icons`).toBe(true);
    }
  });

  it('writes no palette (indexed) PNG, because the quantizer gives different bytes on CI Linux than on Windows (failure 17)', () => {
    const pngs = [...first.files].filter(([path]) => path.endsWith('.png'));
    expect(pngs.length).toBeGreaterThan(0);
    for (const [path, data] of pngs) {
      // IHDR colour type is byte 25 of a PNG: 2 = RGB, 6 = RGBA, 3 = indexed
      expect(data.subarray(1, 4).toString('latin1'), path).toBe('PNG');
      expect([2, 6], path).toContain(data[25]);
    }
  });

  it('renders every file the app ships', () => {
    const paths = [...first.files.keys()];
    for (const size of ANY_SIZES) expect(paths).toContain(`public/icon-${size}.png`);
    for (const size of MASKABLE_SIZES) expect(paths).toContain(`public/icon-maskable-${size}.png`);
    for (const size of APPLE_TOUCH_SIZES) expect(paths).toContain(`public/${appleTouchFile(size)}`);
    for (const path of ['public/favicon.ico', 'public/favicon-16.png', 'public/favicon-32.png', 'public/og-image.png', 'index.html', SURFACES_PATH]) {
      expect(paths).toContain(path);
    }
    for (const device of STARTUP_DEVICES) expect(paths).toContain(`public/${startupFileName(device)}`);
  });

  it('keeps the boot logo within its byte budget', () => {
    expect(first.bootLogo.length).toBeLessThanOrEqual(BOOT_LOGO.maxBytes);
  });

  it('stores the inline boot logo at its display size x the largest dpr, so a dpr 3 phone never upscales it (failure 16)', () => {
    expect(BOOT_LOGO.size).toBeGreaterThanOrEqual(SPLASH_CSS * MAX_DPR);
    const tag = /<img id="boot-splash-logo"[^>]* width="(\d+)" height="(\d+)"/.exec(text('index.html'));
    expect(tag).not.toBeNull();
    expect(Number(tag[1]) * MAX_DPR).toBeLessThanOrEqual(BOOT_LOGO.size);
    expect(Number(tag[2]) * MAX_DPR).toBeLessThanOrEqual(BOOT_LOGO.size);
  });
});

describe('brand/icon-surfaces.json (the hash table of every surface)', () => {
  const surfaces = JSON.parse(text(SURFACES_PATH));

  it('lists every surface with the sha256 of the file on disk', () => {
    expect(surfaces.surfaces.length).toBeGreaterThanOrEqual(ANY_SIZES.length + MASKABLE_SIZES.length + APPLE_TOUCH_SIZES.length + STARTUP_DEVICES.length + 4);
    for (const s of surfaces.surfaces) {
      if (s.path === 'index.html#boot-splash-logo') {
        const logo = /<img id="boot-splash-logo" src="data:image\/webp;base64,([A-Za-z0-9+/=]+)"/.exec(text('index.html'));
        expect(sha256(Buffer.from(logo[1], 'base64')), s.path).toBe(s.sha256);
        continue;
      }
      expect(sha256(read(s.path)), s.path).toBe(s.sha256);
    }
  });

  it('never enlarges: every derivation shrinks its 1:1 master (scale <= 1)', () => {
    for (const m of Object.values(surfaces.masters)) expect(m.sourcePxPerMasterPx).toBe(1);
    for (const s of surfaces.surfaces) {
      expect(s.derivation.scale, s.path).toBeGreaterThan(0);
      expect(s.derivation.scale, s.path).toBeLessThanOrEqual(1);
    }
    expect(MASTER_CROP.size).toBeLessThanOrEqual(SOURCE_SIZE);
  });
});

// ---------------------------------------------------------------- the outputs

const pngFiles = () => {
  const out = readdirSync(join(root, 'public')).filter((f) => f.endsWith('.png')).map((f) => `public/${f}`);
  for (const f of readdirSync(join(root, 'public/splash'))) out.push(`public/splash/${f}`);
  return out;
};
const isAnyIcon = (path) => /^public\/(icon-\d+|favicon-\d+)\.png$/.test(path);

describe('every shipped raster', () => {
  it('is a real PNG; the any icons and favicons are RGBA (own transparent corners), everything else opaque', async () => {
    const files = pngFiles();
    expect(files.length).toBeGreaterThanOrEqual(ANY_SIZES.length + MASKABLE_SIZES.length + APPLE_TOUCH_SIZES.length + 2 + 1 + STARTUP_DEVICES.length);
    for (const path of files) {
      expect(read(path).subarray(0, 8).equals(PNG_SIGNATURE), path).toBe(true);
      const meta = await sharp(read(path)).metadata();
      expect(meta.hasAlpha, path).toBe(isAnyIcon(path));
    }
  }, 120_000);

  it('has the dimensions its name says', async () => {
    const expected = new Map();
    for (const size of ANY_SIZES) expected.set(`public/icon-${size}.png`, [size, size]);
    for (const size of MASKABLE_SIZES) expected.set(`public/icon-maskable-${size}.png`, [size, size]);
    for (const size of APPLE_TOUCH_SIZES) expected.set(`public/${appleTouchFile(size)}`, [size, size]);
    expected.set('public/favicon-16.png', [16, 16]);
    expected.set('public/favicon-32.png', [32, 32]);
    expected.set('public/og-image.png', [1200, 630]);
    for (const d of STARTUP_DEVICES) expected.set(`public/${startupFileName(d)}`, [d.w * d.dpr, d.h * d.dpr]);
    for (const [path, [w, h]] of expected) {
      const meta = await sharp(read(path)).metadata();
      expect([meta.width, meta.height], path).toEqual([w, h]);
    }
  });
});

describe('any icons: rounded tile, transparent corners, no dark fringe', () => {
  it.each(ANY_SIZES)('%i: corners transparent, centre opaque, edge pixels not darker than the darkest fill', async (size) => {
    const { data, width, channels } = await pixels(`public/icon-${size}.png`);
    expect(channels).toBe(4);
    const alphaAt = (x, y) => data[(y * width + x) * 4 + 3];
    for (const [x, y] of [[0, 0], [width - 1, 0], [0, width - 1], [width - 1, width - 1]]) expect(alphaAt(x, y)).toBe(0);
    expect(alphaAt(width >> 1, width >> 1)).toBe(255);
    expect(alphaAt(width >> 1, 0)).toBe(255); // the tile reaches the square's edge mid-side
    let darkest = 255;
    let where = '';
    for (let i = 0; i < data.length; i += 4) {
      const a = data[i + 3];
      // alpha < 32 is under an eighth of a pixel: its colour is quantised away by the premultiplied resize
      if (a < 32 || a === 255) continue;
      const l = lumaOf(data[i], data[i + 1], data[i + 2]);
      if (l < darkest) [darkest, where] = [l, `${(i / 4) % width},${Math.floor(i / 4 / width)}`];
    }
    // the fill's darkest (bottom) is about 9; before the fix (failure 14) top-edge pixels were 0-5
    expect(darkest, where).toBeGreaterThanOrEqual(6);
  });

  it('the 600 px master: every edge pixel is at least as light as the fill under it (failure 14: dark top-edge fringe)', async () => {
    const { any, fill, rim } = await buildMasters(await readSource());
    let edge = 0;
    const darker = [];
    for (let y = 0; y < any.size; y += 1) {
      for (let x = 0; x < any.size; x += 1) {
        const o = (y * any.size + x) * 4;
        const a = any.data[o + 3];
        if (a === 0 || a === 255) continue;
        edge += 1;
        const f = fillAt(fill, rim, x + MASTER_CROP.left, y + MASTER_CROP.top);
        if (lumaOf(any.data[o], any.data[o + 1], any.data[o + 2]) < lumaOf(...f) - 2) darker.push(`${x},${y}`);
      }
    }
    expect(edge).toBeGreaterThan(800); // the four corner curves (the straight edges fall on pixel boundaries)
    expect(darker).toEqual([]);
  }, 60_000);
});

describe('apple-touch icons: opaque full-bleed, no black corners (iOS fills transparency with black and masks itself)', () => {
  it.each(APPLE_TOUCH_SIZES)('%i: no alpha, corners on the tile fill, never black', async (size) => {
    const { data, width, channels } = await pixels(`public/${appleTouchFile(size)}`);
    expect([width, channels]).toEqual([size, 3]);
    for (const [x, y] of [[0, 0], [width - 1, 0], [0, width - 1], [width - 1, width - 1], [width >> 1, 0], [0, width >> 1]]) {
      const i = (y * width + x) * 3;
      for (let c = 0; c < 3; c += 1) {
        expect(data[i + c], `${x},${y}`).toBeGreaterThanOrEqual(6);
        expect(Math.abs(data[i + c] - BRAND.bgRgb[c]), `${x},${y}`).toBeLessThanOrEqual(10);
      }
    }
  });

  it('the apple master has no seam where the rim was removed (per 10-degree sector, outer band vs inner band < 1 level)', async () => {
    const { apple, fill, rim } = await buildMasters(await readSource());
    const { tile } = SOURCE_SHAPE;
    const sectors = Array.from({ length: 36 }, () => ({ outer: [0, 0], inner: [0, 0] }));
    for (let y = 0; y < apple.size; y += 1) {
      for (let x = 0; x < apple.size; x += 1) {
        const sx = x + MASTER_CROP.left;
        const sy = y + MASTER_CROP.top;
        const d = tileDistance(sx, sy, tile);
        if (d < 0.5 || d >= 24) continue;
        if (sy > 540 && sx > 150 && sx < 480) continue; // the coin and its shadow reach the bottom band
        const o = (y * apple.size + x) * 3;
        const v = lumaOf(apple.data[o], apple.data[o + 1], apple.data[o + 2]) - lumaOf(...fillAt(fill, rim, sx, sy));
        if (Math.abs(v) > 12) continue;
        let angle = (Math.atan2(sy - 312.5, sx - 313) * 180) / Math.PI;
        if (angle < 0) angle += 360;
        const band = sectors[Math.floor(angle / 10) % 36][d < 6 ? 'outer' : 'inner'];
        band[0] += v;
        band[1] += 1;
      }
    }
    for (const [i, s] of sectors.entries()) {
      if (s.outer[1] < 50 || s.inner[1] < 50) continue;
      expect(Math.abs(s.outer[0] / s.outer[1] - s.inner[0] / s.inner[1]), `sector ${i * 10} deg`).toBeLessThan(1);
    }
  }, 60_000);
});

describe('maskable icons: the art inside the 0.40 safe circle, full-bleed fill outside', () => {
  it.each(MASKABLE_SIZES)('%i: opaque; outside 0.40 x width nothing departs from the fill (chroma and luma)', async (size) => {
    const { data, width, channels } = await pixels(`public/icon-maskable-${size}.png`);
    expect([width, channels]).toEqual([size, 3]);
    const c = (size - 1) / 2;
    let insideChroma = 0;
    let outsideChroma = 0;
    let outsideLuma = 0;
    for (let y = 0; y < size; y += 1) {
      for (let x = 0; x < size; x += 1) {
        const i = (y * size + x) * 3;
        const r = Math.hypot(x - c, y - c) / size;
        const chroma = Math.max(data[i], data[i + 1], data[i + 2]) - Math.min(data[i], data[i + 1], data[i + 2]);
        if (r > SAFE_RADIUS) {
          outsideChroma = Math.max(outsideChroma, chroma);
          outsideLuma = Math.max(outsideLuma, lumaOf(data[i], data[i + 1], data[i + 2]));
        } else insideChroma = Math.max(insideChroma, chroma);
      }
    }
    // measured: chroma <= 6 and luma <= 24 (the fill's top is about 22); the lime glow would be chroma 50+
    expect(outsideChroma).toBeLessThanOrEqual(ART_THRESHOLD);
    expect(outsideLuma).toBeLessThanOrEqual(BRAND.bgRgb[0] + ART_THRESHOLD);
    expect(insideChroma).toBeGreaterThan(150); // the ring and the coin are there: scaled, not cropped away
  });

  it('pins the art circle: centred, radius MASKABLE_ART_RADIUS of the width, inside SAFE_RADIUS', () => {
    const { maskableArtCircle, masters } = JSON.parse(text(SURFACES_PATH));
    expect(MASKABLE_ART_RADIUS).toBeLessThan(SAFE_RADIUS);
    expect(maskableArtCircle.r / masters.maskable.size).toBeLessThanOrEqual(MASKABLE_ART_RADIUS + 0.001);
    const cx = maskableArtCircle.cx - maskableArtCircle.origin[0];
    const cy = maskableArtCircle.cy - maskableArtCircle.origin[1];
    expect(Math.abs(cx - (masters.maskable.size - 1) / 2)).toBeLessThanOrEqual(1);
    expect(Math.abs(cy - (masters.maskable.size - 1) / 2)).toBeLessThanOrEqual(1);
  });
});

describe('icon-canvas maths', () => {
  const box = { left: 0, top: 0, right: 100, bottom: 100, radius: 20, exponent: 2 };
  it('tileDistance: positive inside, negative outside, exact on a circular corner', () => {
    expect(tileDistance(50, 50, box)).toBe(50);
    expect(tileDistance(50, 5, box)).toBe(5);
    expect(tileDistance(-3, 50, box)).toBe(-3);
    // corner centre (20, 20), radius 20: the point (20 - 20 cos45, ...) is on the arc
    const on = 20 - 20 * Math.SQRT1_2;
    expect(tileDistance(on, on, box)).toBeCloseTo(0, 6);
    expect(tileDistance(on - Math.SQRT1_2, on - Math.SQRT1_2, box)).toBeCloseTo(-1, 6);
    // a squarer corner (n > 2) reaches further into the corner than the circle
    expect(tileDistance(on, on, { ...box, exponent: 2.45 })).toBeGreaterThan(0);
  });

  it('convexHull drops interior points; enclosingCircle covers every hull point', () => {
    const pts = [[0, 0], [10, 0], [10, 10], [0, 10], [5, 5], [2, 7]];
    const hull = convexHull(pts);
    expect(hull).toHaveLength(4);
    expect(hull.some(([x, y]) => x === 5 && y === 5)).toBe(false);
    const circle = enclosingCircle(hull);
    expect(circle.cx).toBeCloseTo(5, 6);
    expect(circle.cy).toBeCloseTo(5, 6);
    expect(circle.r).toBeCloseTo(Math.hypot(5, 5) + 0.5, 6); // + half a pixel: hull points are pixel centres
  });
});

// ---------------------------------------------------------------- theme colours

describe('theme colours from the icon: lime replaces mint, contrast holds in both themes', () => {
  const triplet = (css, selector, token) => {
    const block = css.slice(css.indexOf(selector));
    const m = new RegExp(`--${token}:\\s*(\\d+) (\\d+) (\\d+)`).exec(block);
    return m ? m.slice(1).map(Number) : null;
  };
  const brandCss = text('src/styles/brand.css');
  const tokens = text('node_modules/@fawxzzy/app-kit/dist/theme/tokens.css');
  const dark = { canvas: triplet(tokens, ':root {', 'fx-canvas'), deep: triplet(tokens, ':root {', 'fx-canvas-deep') };
  const light = { canvas: triplet(tokens, ':root[data-theme="light"]', 'fx-canvas'), deep: triplet(tokens, ':root[data-theme="light"]', 'fx-canvas-deep') };
  const brandDark = (t) => triplet(brandCss, ':root,', t);
  const brandLight = (t) => triplet(brandCss, ':root[data-theme="light"]', t);

  it('brand.css overrides the app-kit accent with the icon palette, the system-light block equal to the explicit one', () => {
    expect(brandDark('fx-accent')).toEqual(BRAND.limeRgb);
    expect(brandDark('fx-accent-strong')).toEqual(BRAND.limeDeepRgb);
    expect(brandDark('fx-glow')).toEqual(BRAND.limeBrightRgb);
    expect(brandLight('fx-accent')).toEqual(BRAND.limeInkRgb);
    expect(brandLight('fx-accent-strong')).toEqual(BRAND.limeInkStrongRgb);
    expect(triplet(brandCss, '@media (prefers-color-scheme: light)', 'fx-accent')).toEqual(BRAND.limeInkRgb);
    // brand.css comes after every kit stylesheet (layout, menu, fonts) so its accent wins, and before the app's own CSS.
    expect(text('src/main.tsx')).toMatch(/import '@fawxzzy\/app-kit\/layout\/layout\.css';\n(?:import '@fawxzzy\/app-kit\/[\w/-]+\.css';\n)*import '\.\/styles\/brand\.css';\nimport '\.\/styles\/app\.css';/);
  });

  it('meets 4.5:1 for text and 3:1 for UI in the dark and the light theme', () => {
    expect(dark.canvas && light.canvas && dark.deep && light.deep).toBeTruthy();
    // dark theme
    expect(contrast(brandDark('fx-accent'), dark.canvas)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(brandDark('fx-accent'), dark.deep)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(brandDark('fx-accent-strong'), dark.canvas)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(brandDark('fx-on-accent'), brandDark('fx-accent'))).toBeGreaterThanOrEqual(4.5);
    // light theme: lime itself is ~1.3:1 on the light canvas, hence the darker lime ink
    expect(contrast(BRAND.limeRgb, light.canvas)).toBeLessThan(3);
    expect(contrast(brandLight('fx-accent'), light.canvas)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(brandLight('fx-accent'), light.deep)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(brandLight('fx-accent-strong'), light.canvas)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(brandLight('fx-on-accent'), brandLight('fx-accent'))).toBeGreaterThanOrEqual(4.5);
    // the install screen and splash are always dark: lime, gold and the dock button on the tile fill
    expect(contrast(BRAND.limeRgb, BRAND.bgRgb)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(BRAND.goldRgb, BRAND.bgRgb)).toBeGreaterThanOrEqual(4.5);
    expect(contrast([10, 10, 12], BRAND.limeRgb)).toBeGreaterThanOrEqual(4.5);
  });

  it('keeps the lime ink the same hue as the lime (a darker lime, not another colour)', () => {
    const hue = (rgb) => hsv(...rgb)[0];
    for (const key of ['limeInkRgb', 'limeInkStrongRgb', 'limeDeepRgb', 'limeBrightRgb']) expect(Math.abs(hue(BRAND[key]) - hue(BRAND.limeRgb)), key).toBeLessThan(5);
  });

  it('no retired mint or old gold or old background is left in the app, the manifest or index.html', () => {
    const files = ['index.html', 'public/manifest.webmanifest'];
    const walk = (dir) => {
      for (const entry of readdirSync(join(root, dir), { withFileTypes: true })) {
        const path = `${dir}/${entry.name}`;
        if (entry.isDirectory()) walk(path);
        // Test files are skipped: they name a retired colour only to assert it is gone.
        else if (/\.(ts|tsx|css|html)$/.test(entry.name) && !/\.test\.(ts|tsx)$/.test(entry.name)) files.push(path);
      }
    };
    walk('src');
    for (const path of files) {
      const body = text(path).toLowerCase();
      for (const colour of RETIRED_COLOURS) expect(body.includes(colour.toLowerCase()), `${path} still has ${colour}`).toBe(false);
    }
  });
});

// ---------------------------------------------------------------- manifest, favicon, index.html

describe('manifest', () => {
  const manifest = JSON.parse(text('public/manifest.webmanifest'));
  it('uses the tile fill for theme and background colour', () => {
    expect(manifest.theme_color).toBe(BRAND.bg);
    expect(manifest.background_color).toBe(BRAND.bg);
  });

  it('lists any 48..512 and maskable 192 and 512', () => {
    const summary = manifest.icons.map((i) => `${i.purpose}:${i.sizes}`);
    expect(summary).toEqual([...ANY_SIZES.map((s) => `any:${s}x${s}`), ...MASKABLE_SIZES.map((s) => `maskable:${s}x${s}`)]);
  });

  it('points at files that exist with the declared size', async () => {
    for (const icon of manifest.icons) {
      const path = `public${icon.src}`;
      expect(existsSync(join(root, path)), path).toBe(true);
      const meta = await sharp(read(path)).metadata();
      expect(`${meta.width}x${meta.height}`, path).toBe(icon.sizes);
      expect(icon.type).toBe('image/png');
    }
  });

  it('keeps the file names installed apps already know', () => {
    const srcs = manifest.icons.map((i) => i.src);
    for (const name of ['/icon-192.png', '/icon-512.png', '/icon-maskable-512.png']) expect(srcs).toContain(name);
  });
});

describe('favicon.ico', () => {
  const ico = read('public/favicon.ico');
  it('has 16, 32 and 48 px PNG-compressed entries inside the file', () => {
    expect([ico.readUInt16LE(0), ico.readUInt16LE(2), ico.readUInt16LE(4)]).toEqual([0, 1, FAVICON_SIZES.length]);
    FAVICON_SIZES.forEach((size, index) => {
      const at = 6 + index * 16;
      expect([ico[at], ico[at + 1]]).toEqual([size, size]);
      const length = ico.readUInt32LE(at + 8);
      const offset = ico.readUInt32LE(at + 12);
      expect(offset + length).toBeLessThanOrEqual(ico.length);
      const entry = ico.subarray(offset, offset + length);
      expect(entry.subarray(0, 8).equals(PNG_SIGNATURE)).toBe(true);
      expect([entry.readUInt32BE(16), entry.readUInt32BE(20)]).toEqual([size, size]);
    });
  });

  it('buildIco writes 256 px entries as 0 and keeps offsets contiguous', () => {
    const data = Buffer.from('abc');
    const built = buildIco([{ size: 256, data }, { size: 16, data }]);
    expect([built[6], built[7], built[22], built[23]]).toEqual([0, 0, 16, 16]);
    expect(built.readUInt32LE(18)).toBe(6 + 32);
    expect(built.readUInt32LE(34)).toBe(6 + 32 + 3);
  });
});

describe('index.html', () => {
  const html = text('index.html');
  it('uses the brand colour and none of the old ones', () => {
    expect(html).toContain(`<meta name="theme-color" content="${BRAND.bg}" />`);
    expect(html).not.toContain('#0f1115');
    expect(html).not.toContain('icon.svg');
  });

  it('links only icons and files that exist', () => {
    const refs = [...html.matchAll(/(?:href|src)="(\/[^"]*)"/g)].map((m) => m[1]).filter((r) => r !== '/src/main.tsx');
    expect(refs.length).toBeGreaterThan(10);
    for (const ref of refs) expect(existsSync(join(root, 'public', ref)), ref).toBe(true);
    for (const name of ['/favicon.ico', '/favicon-32.png', '/favicon-16.png', '/manifest.webmanifest', ...APPLE_TOUCH_SIZES.map((s) => `/${appleTouchFile(s)}`)]) {
      expect(refs).toContain(name);
    }
  });

  it('every apple-touch-icon link points at an opaque apple-touch-icon*.png of the declared size (failure 6 guard)', async () => {
    const links = [...html.matchAll(/<link rel="apple-touch-icon"([^>]*)>/g)].map((m) => m[1]);
    expect(links.length).toBe(APPLE_TOUCH_SIZES.length);
    for (const attrs of links) {
      const href = /href="([^"]+)"/.exec(attrs)?.[1] ?? '';
      const sizes = /sizes="(\d+)x\d+"/.exec(attrs)?.[1];
      expect(href, attrs).toMatch(/^\/apple-touch-icon(-\d+)?\.png$/);
      const meta = await sharp(read(`public${href}`)).metadata();
      expect(meta.hasAlpha, href).toBe(false);
      expect(String(meta.width), href).toBe(sizes);
    }
  });

  it('has the share-card tags with an absolute image url', () => {
    expect(html).toContain('<meta name="description"');
    expect(html).toContain('<meta property="og:title"');
    expect(html).toContain('<meta property="og:description"');
    expect(html).toContain('<meta property="og:image" content="https://finance.fawxzzy.com/og-image.png" />');
    expect(html).toContain('<meta name="twitter:card" content="summary_large_image" />');
  });

  it('lists a launch image for every device, with the right media query and file size', async () => {
    const block = html.slice(html.indexOf(STARTUP_START), html.indexOf(STARTUP_END));
    expect(block).toContain(startupLinks());
    const links = [...block.matchAll(/href="([^"]+)" media="([^"]+)"/g)];
    expect(links).toHaveLength(STARTUP_DEVICES.length);
    for (const device of STARTUP_DEVICES) {
      const link = links.find((l) => l[1] === `/${startupFileName(device)}`);
      expect(link?.[2], startupFileName(device)).toBe(startupMedia(device));
      expect(startupMedia(device)).toMatch(/orientation: portrait/);
    }
    for (const [href, media] of links.map((l) => [l[1], l[2]])) {
      const w = Number(/device-width: (\d+)px/.exec(media)?.[1]);
      const h = Number(/device-height: (\d+)px/.exec(media)?.[1]);
      const dpr = Number(/pixel-ratio: (\d+)/.exec(media)?.[1]);
      const meta = await sharp(read(`public${href}`)).metadata();
      expect([meta.width, meta.height], href).toEqual([w * dpr, h * dpr]);
    }
  });

  it('keeps the launch images small and out of the service-worker precache', () => {
    const total = STARTUP_DEVICES.reduce((sum, d) => sum + statSync(join(root, 'public', startupFileName(d))).size, 0);
    expect(total).toBeLessThan(3 * 1024 * 1024);
    const config = text('vite.config.ts');
    expect(config).toContain("'splash/**'");
    expect(config).toContain("'og-image.png'");
  });

  it('has an inline splash: tiny data-uri logo, no external request, reduced motion respected', async () => {
    const logo = /<img id="boot-splash-logo" src="data:image\/webp;base64,([A-Za-z0-9+/=]+)"/.exec(html);
    expect(logo).toBeTruthy();
    const bytes = Buffer.from(logo[1], 'base64');
    expect(bytes.length).toBeLessThanOrEqual(BOOT_LOGO.maxBytes);
    const meta = await sharp(bytes).metadata();
    expect([meta.format, meta.width, meta.height]).toEqual(['webp', BOOT_LOGO.size, BOOT_LOGO.size]);
    const style = /<style>([\s\S]*?)<\/style>/.exec(html)?.[1] ?? '';
    expect(style).not.toMatch(/url\(|@import/);
    expect(style).toContain('prefers-reduced-motion: reduce');
    expect(style).toContain('position: fixed'); // an overlay, so it cannot shift the layout
    expect(html).toContain('<div id="boot-splash" aria-hidden="true">');
    expect(html.indexOf('id="boot-splash"')).toBeLessThan(html.indexOf('/src/main.tsx'));
    expect(html.length).toBeLessThan(40 * 1024);
  });
});

describe('brand docs and leftovers', () => {
  it('documents the source, the measurements, the palette and regeneration', () => {
    const doc = text('docs/BRAND.md');
    for (const value of [SOURCE_SHA256, BRAND.bg, BRAND.lime, BRAND.limeInk, BRAND.gold, 'npm run icons', 'superellipse', 'icon-surfaces.json']) expect(doc).toContain(value);
  });

  it('has no old source or svg icon and nothing in the app refers to one', () => {
    expect(existsSync(join(root, 'brand/source/fawxzzy-finance-logo-1254.png'))).toBe(false);
    expect(existsSync(join(root, 'public/icon.svg'))).toBe(false);
    for (const path of ['index.html', 'public/manifest.webmanifest', 'vite.config.ts', 'scripts/offline-proof.mjs']) {
      expect(text(path), path).not.toMatch(/icon\.svg|#0f1115|logo-1254/);
    }
  });

  it('keeps personal data out of the brand notes', () => {
    const doc = text('docs/BRAND.md');
    expect(doc).not.toMatch(/@[a-z0-9-]+\.(com|net|org)/i);
    expect(doc).toContain('provided by the owner on 2026-12-30');
  });
});

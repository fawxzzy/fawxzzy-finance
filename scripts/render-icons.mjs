#!/usr/bin/env node
// The one deterministic icon generator. Every raster the app ships is rendered from the owner's icon v2
// (brand/source/fawxzzy-finance-icon-v2.png): manifest icons ("any" and maskable), apple-touch, favicons, the og
// image, the iOS launch images, the in-app 3x logo (icon-288) and the inline pre-JS splash logo. It also writes brand/icon-surfaces.json, the
// list of every generated file with its size, sha256 and how it was derived.
//
//   npm run icons             write public/**, brand/icon-surfaces.json and refresh the marked blocks of index.html
//   npm run icons -- --check  render in memory and fail if a file on disk differs (same machine only)
//
// The source is a 627 px rounded tile drawn on opaque black (docs/BRAND.md). The pipeline measures the tile and
// rebuilds it (scripts/icon-canvas.mjs) instead of cropping it, because each output needs what the file lacks:
//   - "any" icons: RGBA, the tile with TRANSPARENT rounded corners and no black fringe (the source has no alpha);
//   - apple-touch and maskable: OPAQUE full-bleed squares of the tile's own fill (iOS paints transparency black and
//     masks the corners itself; Android crops maskables to any shape inside the 0.4 circle);
//   - favicons (the whole tile: decided over a tighter crop, which would cut the ring or the coin), og image,
//     launch images, inline splash: made from the "any" master.
// Rules: the source hash and shape must match scripts/brand.mjs (refuse otherwise); masters are 1:1 with source
// pixels and every output is a lanczos3 SHRINK of a master (never enlarged: derivation.scale <= 1 for every file);
// the same input gives the same bytes; no dependency beyond sharp.
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import sharp from 'sharp';
import {
  ANY_SIZES,
  ANY_TILE,
  APP_LOGO_SIZE,
  APPLE_TOUCH_SIZES,
  ART_THRESHOLD,
  BOOT_LOGO,
  BRAND,
  FAVICON_SIZES,
  MASKABLE_ART_RADIUS,
  MASKABLE_SIZES,
  MASTER_CROP,
  OG_ICON,
  OG_SIZE,
  RIM_DEPTH,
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
import { artHull, enclosingCircle, fitFill, fullBleedSquare, measureRim, tileDistance, tiledRgba } from './icon-canvas.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const BG = { r: BRAND.bgRgb[0], g: BRAND.bgRgb[1], b: BRAND.bgRgb[2] };
const PNG_OPTIONS = { compressionLevel: 9, adaptiveFiltering: false, palette: false };

export const BOOT_LOGO_START = '<!-- boot-logo:start (written by npm run icons) -->';
export const BOOT_LOGO_END = '<!-- boot-logo:end -->';
export const STARTUP_START = '<!-- startup-images:start (written by npm run icons) -->';
export const STARTUP_END = '<!-- startup-images:end -->';
export const SURFACES_PATH = 'brand/icon-surfaces.json';

export function sha256(buffer) {
  return createHash('sha256').update(buffer).digest('hex');
}

/**
 * Checks that the source is what the pipeline was built for and returns its RGB pixels. Refuses on any mismatch:
 * a different file, a different size, a transparent pixel, or a non-black outside means the measurements no longer
 * hold and the constants in scripts/brand.mjs must be measured again.
 */
export async function readSource() {
  const buffer = await readFile(new URL(`../${SOURCE_PATH}`, import.meta.url));
  if (sha256(buffer) !== SOURCE_SHA256) throw new Error(`${SOURCE_PATH} does not match the pinned sha256 in scripts/brand.mjs`);
  const { data: rgba, info } = await sharp(buffer).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  if (info.width !== SOURCE_SIZE || info.height !== SOURCE_SIZE) throw new Error(`the icon source must be ${SOURCE_SIZE}x${SOURCE_SIZE}`);
  const raw = Buffer.alloc(SOURCE_SIZE * SOURCE_SIZE * 3);
  const { tile } = SOURCE_SHAPE;
  for (let p = 0, y = 0; y < SOURCE_SIZE; y += 1) {
    for (let x = 0; x < SOURCE_SIZE; x += 1, p += 1) {
      const i = p * 4;
      if (rgba[i + 3] !== 255) throw new Error(`the icon source has a transparent pixel at ${x},${y}: re-measure (docs/BRAND.md)`);
      if (tileDistance(x, y, tile) < -2.5 && Math.max(rgba[i], rgba[i + 1], rgba[i + 2]) > SOURCE_SHAPE.outsideMaxLevel) {
        throw new Error(`the icon source is not black outside its tile at ${x},${y}: re-measure (docs/BRAND.md)`);
      }
      raw[p * 3] = rgba[i];
      raw[p * 3 + 1] = rgba[i + 1];
      raw[p * 3 + 2] = rgba[i + 2];
    }
  }
  return { buffer, raw };
}

/** The measured models and the 1:1 masters every output is shrunk from. */
export async function buildMasters(source) {
  const { raw } = source;
  const W = SOURCE_SIZE;
  const { tile } = SOURCE_SHAPE;
  const fill = fitFill(raw, W, tile, { rimDepth: RIM_DEPTH });
  const rim = measureRim(raw, W, tile, fill, RIM_DEPTH);
  const circle = enclosingCircle(artHull(raw, W, tile, fill, rim, ART_THRESHOLD));
  const { left, top, size } = MASTER_CROP;
  const any = { data: tiledRgba(raw, W, tile, fill, rim, left, top, size, ANY_TILE), size, channels: 4 };
  const apple = { data: fullBleedSquare(raw, W, tile, fill, rim, left, top, size), size, channels: 3 };
  // maskable: the art's enclosing circle, centred, at MASKABLE_ART_RADIUS of the width; the square reaches past the
  // source on every side, where the canvas is the fill model (no source pixel is enlarged, the square is shrunk).
  let mSize = Math.ceil(circle.r / MASKABLE_ART_RADIUS);
  if (mSize % 2) mSize += 1;
  const mx = Math.round(circle.cx - (mSize - 1) / 2);
  const my = Math.round(circle.cy - (mSize - 1) / 2);
  const maskable = { data: fullBleedSquare(raw, W, tile, fill, rim, mx, my, mSize), size: mSize, channels: 3, origin: [mx, my] };
  return { fill, rim, circle, any, apple, maskable };
}

const masterImage = (m) => sharp(m.data, { raw: { width: m.size, height: m.size, channels: m.channels } });

/** A master shrunk to `size` (refuses to enlarge). RGBA stays RGBA; RGB stays opaque. */
async function shrink(master, size) {
  if (size > master.size) throw new Error(`refusing to enlarge a ${master.size} px master to ${size} px`);
  const image = masterImage(master).resize(size, size, { kernel: 'lanczos3' });
  return (master.channels === 3 ? image.removeAlpha() : image.ensureAlpha()).png(PNG_OPTIONS).toBuffer();
}

/** ICO with PNG-compressed entries, written by hand so there is no dependency. */
export function buildIco(entries) {
  const header = Buffer.alloc(6 + entries.length * 16);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2); // type: icon
  header.writeUInt16LE(entries.length, 4);
  let offset = header.length;
  entries.forEach(({ size, data }, index) => {
    const at = 6 + index * 16;
    header.writeUInt8(size >= 256 ? 0 : size, at);
    header.writeUInt8(size >= 256 ? 0 : size, at + 1);
    header.writeUInt8(0, at + 2); // palette colours
    header.writeUInt8(0, at + 3);
    header.writeUInt16LE(1, at + 4); // planes
    header.writeUInt16LE(32, at + 6); // bits per pixel
    header.writeUInt32LE(data.length, at + 8);
    header.writeUInt32LE(offset, at + 12);
    offset += data.length;
  });
  return Buffer.concat([header, ...entries.map((entry) => entry.data)]);
}

/** A flat background with the "any" icon composited in the middle. */
async function onBackground(masters, width, height, iconSize, { glow = false } = {}) {
  const icon = await shrink(masters.any, iconSize);
  const layers = [];
  if (glow) {
    // a wide soft lime glow (smoothstep falloff, no transcendental maths), blended with "screen"
    const g = Buffer.alloc(width * height * 3);
    const cx = (width - 1) / 2;
    const cy = (height - 1) / 2;
    const reach = iconSize * 0.9;
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        const t = Math.min(1, Math.hypot(x - cx, y - cy) / reach);
        const fall = (1 - t * t * (3 - 2 * t)) ** 2;
        const i = (y * width + x) * 3;
        for (let c = 0; c < 3; c += 1) g[i + c] = Math.round(BRAND.limeBrightRgb[c] * 0.22 * fall);
      }
    }
    layers.push({ input: g, raw: { width, height, channels: 3 }, blend: 'screen' });
  }
  const base = await sharp({ create: { width, height, channels: 3, background: BG } }).composite(layers).png(PNG_OPTIONS).toBuffer();
  const out = sharp(base)
    .composite([{ input: icon, left: Math.round((width - iconSize) / 2), top: Math.round((height - iconSize) / 2) }])
    .removeAlpha();
  // Lossless only (failure 17): sharp's palette quantizer (libimagequant) gave different bytes on CI Linux than on
  // Windows, so a quantized launch image could never match the committed file on both.
  return out.png(PNG_OPTIONS).toBuffer();
}

async function renderBootLogo(masters) {
  if (BOOT_LOGO.size > masters.any.size) throw new Error('boot logo larger than its master');
  return masterImage(masters.any)
    .resize(BOOT_LOGO.size, BOOT_LOGO.size, { kernel: 'lanczos3' })
    .webp({ quality: BOOT_LOGO.quality, alphaQuality: 100, effort: 6, smartSubsample: true })
    .toBuffer();
}

export function startupLinks() {
  return STARTUP_DEVICES.map(
    (d) => `    <link rel="apple-touch-startup-image" href="/${startupFileName(d)}" media="${startupMedia(d)}" />`,
  ).join('\n');
}

function replaceBlock(html, start, end, body) {
  const from = html.indexOf(start);
  const to = html.indexOf(end);
  if (from === -1 || to === -1 || to < from) throw new Error(`index.html is missing the block ${start}`);
  return `${html.slice(0, from + start.length)}\n${body}\n    ${html.slice(to)}`;
}

/** index.html with both generated blocks refreshed. */
export function applyIndexBlocks(html, bootLogo) {
  const img = `    <img id="boot-splash-logo" src="data:image/webp;base64,${bootLogo.toString('base64')}" width="${SPLASH_CSS}" height="${SPLASH_CSS}" alt="" decoding="sync" />`;
  return replaceBlock(replaceBlock(html, BOOT_LOGO_START, BOOT_LOGO_END, img), STARTUP_START, STARTUP_END, startupLinks());
}

/** Every generated file as a Map of path (relative to the repo root) to bytes. Pure: nothing is written. */
export async function renderAll() {
  const source = await readSource();
  const masters = await buildMasters(source);
  const files = new Map();
  const surfaces = [];
  const add = (surface, path, data, width, height, master, iconPx = width) => {
    files.set(path, data);
    surfaces.push({ surface, path, width, height, sha256: sha256(data), derivation: { master, scale: Number((iconPx / masters[master].size).toFixed(4)) } });
  };
  for (const size of ANY_SIZES) add('manifest any', `public/icon-${size}.png`, await shrink(masters.any, size), size, size, 'any');
  add('in-app logo (3x, precached)', `public/icon-${APP_LOGO_SIZE}.png`, await shrink(masters.any, APP_LOGO_SIZE), APP_LOGO_SIZE, APP_LOGO_SIZE, 'any');
  for (const size of MASKABLE_SIZES) add('manifest maskable', `public/icon-maskable-${size}.png`, await shrink(masters.maskable, size), size, size, 'maskable');
  for (const size of APPLE_TOUCH_SIZES) add('apple-touch-icon', `public/${appleTouchFile(size)}`, await shrink(masters.apple, size), size, size, 'apple');
  const faviconPngs = [];
  for (const size of FAVICON_SIZES) faviconPngs.push({ size, data: await shrink(masters.any, size) });
  add('favicon', 'public/favicon-16.png', faviconPngs[0].data, 16, 16, 'any');
  add('favicon', 'public/favicon-32.png', faviconPngs[1].data, 32, 32, 'any');
  add('favicon', 'public/favicon.ico', buildIco(faviconPngs), 48, 48, 'any');
  add('og image', 'public/og-image.png', await onBackground(masters, OG_SIZE.width, OG_SIZE.height, OG_ICON, { glow: true }), OG_SIZE.width, OG_SIZE.height, 'any', OG_ICON);
  for (const d of STARTUP_DEVICES) {
    const w = d.w * d.dpr;
    const h = d.h * d.dpr;
    const icon = SPLASH_CSS * d.dpr;
    add('ios startup image', `public/${startupFileName(d)}`, await onBackground(masters, w, h, icon), w, h, 'any', icon);
  }
  const bootLogo = await renderBootLogo(masters);
  surfaces.push({
    surface: 'inline boot splash (index.html data uri)',
    path: 'index.html#boot-splash-logo',
    width: BOOT_LOGO.size,
    height: BOOT_LOGO.size,
    sha256: sha256(bootLogo),
    derivation: { master: 'any', scale: Number((BOOT_LOGO.size / masters.any.size).toFixed(4)) },
  });
  const html = await readFile(new URL('../index.html', import.meta.url), 'utf8');
  files.set('index.html', Buffer.from(applyIndexBlocks(html, bootLogo), 'utf8'));
  const manifest = {
    source: { path: SOURCE_PATH, sha256: SOURCE_SHA256, size: SOURCE_SIZE },
    masters: Object.fromEntries(
      ['any', 'apple', 'maskable'].map((k) => [k, { size: masters[k].size, channels: masters[k].channels, sourcePxPerMasterPx: 1 }]),
    ),
    maskableArtCircle: { cx: masters.circle.cx, cy: masters.circle.cy, r: Number(masters.circle.r.toFixed(2)), origin: masters.maskable.origin },
    surfaces,
  };
  files.set(SURFACES_PATH, Buffer.from(`${JSON.stringify(manifest, null, 2)}\n`, 'utf8'));
  return { files, bootLogo, source, masters, surfaces };
}

async function main() {
  const check = process.argv.includes('--check');
  const { files } = await renderAll();
  let different = 0;
  let total = 0;
  for (const [path, data] of files) {
    const url = new URL(`../${path}`, import.meta.url);
    if (check) {
      const onDisk = await readFile(url).catch(() => null);
      if (!onDisk || !onDisk.equals(data)) {
        different += 1;
        console.error(`differs: ${path}`);
      }
    } else {
      await mkdir(dirname(fileURLToPath(url)), { recursive: true });
      await writeFile(url, data);
      if (path.endsWith('.png') || path.endsWith('.ico')) total += data.length;
    }
  }
  if (check) {
    if (different > 0) process.exit(1);
    console.log(`icons: ${files.size} files match`);
  } else {
    console.log(`icons: wrote ${files.size} files (${(total / 1024).toFixed(0)} KB of images) from ${SOURCE_PATH} in ${root}`);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main();
}

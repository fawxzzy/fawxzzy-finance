#!/usr/bin/env node
// The one deterministic icon generator. Every raster the app ships is rendered from the owner's logo
// (brand/source/fawxzzy-finance-logo-1254.png): manifest icons, maskable, apple-touch, favicons, the og image,
// the iOS launch images and the inline pre-JS splash logo.
//
//   npm run icons             write public/** and refresh the marked blocks of index.html
//   npm run icons -- --check  render in memory and fail if a file on disk differs (same machine only)
//
// Rules: opaque output only (iOS fills transparency with black), the same input always gives the same bytes,
// no dependency beyond sharp, and the source hash must match scripts/brand.mjs.
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import sharp from 'sharp';
import {
  ANY_SIZES,
  APPLE_TOUCH_SIZES,
  BOOT_LOGO,
  BRAND,
  CONTENT_THRESHOLD,
  FAVICON_CROP,
  FAVICON_SIZES,
  MASKABLE_SIZES,
  OG_SIZE,
  SAFE_RADIUS,
  SOURCE_PATH,
  SOURCE_SHA256,
  SOURCE_SIZE,
  STARTUP_DEVICES,
  startupFileName,
  startupMedia,
} from './brand.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const BG = { r: BRAND.bgRgb[0], g: BRAND.bgRgb[1], b: BRAND.bgRgb[2] };
const PNG_OPTIONS = { compressionLevel: 9, adaptiveFiltering: false, palette: false };

export const BOOT_LOGO_START = '<!-- boot-logo:start (written by npm run icons) -->';
export const BOOT_LOGO_END = '<!-- boot-logo:end -->';
export const STARTUP_START = '<!-- startup-images:start (written by npm run icons) -->';
export const STARTUP_END = '<!-- startup-images:end -->';

export function sha256(buffer) {
  return createHash('sha256').update(buffer).digest('hex');
}

/** Distance of the farthest picture pixel from the centre, in px (picture = differs from the background). */
export function maxContentRadius(raw, width, channels = 3, threshold = CONTENT_THRESHOLD, bg = BRAND.bgRgb) {
  const height = raw.length / (width * channels);
  const cx = (width - 1) / 2;
  const cy = (height - 1) / 2;
  let max = 0;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const i = (y * width + x) * channels;
      const diff = Math.max(Math.abs(raw[i] - bg[0]), Math.abs(raw[i + 1] - bg[1]), Math.abs(raw[i + 2] - bg[2]));
      if (diff > threshold) max = Math.max(max, Math.hypot(x - cx, y - cy));
    }
  }
  return max;
}

async function readSource() {
  const buffer = await readFile(new URL(`../${SOURCE_PATH}`, import.meta.url));
  if (sha256(buffer) !== SOURCE_SHA256) {
    throw new Error(`${SOURCE_PATH} does not match the pinned sha256 in scripts/brand.mjs`);
  }
  const { data, info } = await sharp(buffer).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  if (info.width !== SOURCE_SIZE || info.height !== SOURCE_SIZE || info.channels !== 3) {
    throw new Error('the logo source must be 1254x1254 RGB');
  }
  return { buffer, raw: data };
}

const png = (pipeline) => pipeline.flatten({ background: BG }).removeAlpha().png(PNG_OPTIONS).toBuffer();
const fromSource = (source, size, crop) => {
  let image = sharp(source.buffer);
  if (crop) image = image.extract({ left: crop.left, top: crop.top, width: crop.size, height: crop.size });
  return png(image.resize(size, size, { kernel: 'lanczos3' }));
};

/** The whole logo scaled so every picture pixel sits inside the central circle of radius SAFE_RADIUS * size. */
async function renderMaskable(source, size) {
  const fraction = maxContentRadius(source.raw, SOURCE_SIZE) / SOURCE_SIZE;
  let inner = Math.floor((SAFE_RADIUS * size - 1.5) / fraction);
  if (inner % 2 !== size % 2) inner -= 1; // centred on a pixel boundary: no half-pixel drift
  const scaled = await sharp(source.buffer).resize(inner, inner, { kernel: 'lanczos3' }).removeAlpha().raw().toBuffer();
  const pad = (size - inner) / 2;
  return png(
    sharp(scaled, { raw: { width: inner, height: inner, channels: 3 } }).extend({
      top: pad,
      bottom: pad,
      left: pad,
      right: pad,
      background: BG,
    }),
  );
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

/** 1200x630 share image: a wide soft mint glow on the background (blended with "screen"), the round-feathered logo centred on top. */
async function renderOg(source) {
  const { width, height } = OG_SIZE;
  const { rgba } = await featheredLogo(source, height);
  const glow = Buffer.alloc(width * height * 3);
  const cx = (width - 1) / 2;
  const cy = (height - 1) / 2;
  const reach = 460;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const t = Math.min(1, Math.hypot(x - cx, y - cy) / reach);
      const fall = (1 - t * t * (3 - 2 * t)) ** 2; // smoothstep falloff, no transcendental maths
      const i = (y * width + x) * 3;
      for (let c = 0; c < 3; c += 1) glow[i + c] = Math.round(BRAND.mintRgb[c] * 0.3 * fall);
    }
  }
  const base = await sharp({ create: { width, height, channels: 3, background: BG } })
    .composite([{ input: glow, raw: { width, height, channels: 3 }, blend: 'screen' }])
    .png(PNG_OPTIONS)
    .toBuffer();
  return sharp(base)
    .composite([{ input: rgba, raw: { width: height, height, channels: 4 }, left: Math.round((width - height) / 2), top: 0 }])
    .removeAlpha()
    .png(PNG_OPTIONS)
    .toBuffer();
}

/** The logo scaled to size px with a round feathered edge (alpha), so it blends into a flat background without a visible box. */
async function featheredLogo(source, size) {
  const rgb = await sharp(source.buffer).resize(size, size, { kernel: 'lanczos3' }).removeAlpha().raw().toBuffer();
  const rgba = Buffer.alloc(size * size * 4);
  const c = (size - 1) / 2;
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const t = Math.min(1, Math.max(0, (Math.hypot(x - c, y - c) / (size / 2) - 0.9) / 0.1)); // opaque to 90 percent of the radius, clear at 100
      const o = (y * size + x) * 4;
      const i = (y * size + x) * 3;
      rgba[o] = rgb[i];
      rgba[o + 1] = rgb[i + 1];
      rgba[o + 2] = rgb[i + 2];
      rgba[o + 3] = Math.round(255 * (1 - t * t * (3 - 2 * t)));
    }
  }
  return { rgba, size };
}

/** iOS launch image: background, logo centred at 40 percent of the short side, palette PNG to keep it small. */
async function renderStartup(source, { w, h, dpr }) {
  const width = w * dpr;
  const height = h * dpr;
  const size = Math.round(Math.min(width, height) * 0.4);
  const { rgba } = await featheredLogo(source, size);
  return sharp({ create: { width, height, channels: 3, background: BG } })
    .composite([{ input: rgba, raw: { width: size, height: size, channels: 4 }, left: Math.round((width - size) / 2), top: Math.round((height - size) / 2) }])
    .removeAlpha()
    .png({ compressionLevel: 9, adaptiveFiltering: false, palette: true, colours: 128, dither: 1, effort: 10 })
    .toBuffer();
}

async function renderBootLogo(source) {
  const { rgba, size } = await featheredLogo(source, BOOT_LOGO.size);
  return sharp(rgba, { raw: { width: size, height: size, channels: 4 } })
    .webp({ quality: BOOT_LOGO.quality, effort: 6, smartSubsample: true })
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
  const img = `    <img id="boot-splash-logo" src="data:image/webp;base64,${bootLogo.toString('base64')}" width="112" height="112" alt="" decoding="sync" />`;
  return replaceBlock(replaceBlock(html, BOOT_LOGO_START, BOOT_LOGO_END, img), STARTUP_START, STARTUP_END, startupLinks());
}

/** Every generated file as a Map of path (relative to the repo root) to bytes. Pure: nothing is written. */
export async function renderAll() {
  const source = await readSource();
  const files = new Map();
  for (const size of ANY_SIZES) files.set(`public/icon-${size}.png`, await fromSource(source, size));
  for (const size of MASKABLE_SIZES) files.set(`public/icon-maskable-${size}.png`, await renderMaskable(source, size));
  files.set('public/apple-touch-icon.png', await fromSource(source, 180));
  files.set('public/apple-touch-icon-167.png', await fromSource(source, 167));
  const faviconPngs = [];
  for (const size of FAVICON_SIZES) faviconPngs.push({ size, data: await fromSource(source, size, FAVICON_CROP) });
  files.set('public/favicon-16.png', faviconPngs[0].data);
  files.set('public/favicon-32.png', faviconPngs[1].data);
  files.set('public/favicon.ico', buildIco(faviconPngs));
  files.set('public/og-image.png', await renderOg(source));
  for (const device of STARTUP_DEVICES) files.set(`public/${startupFileName(device)}`, await renderStartup(source, device));
  const bootLogo = await renderBootLogo(source);
  const html = await readFile(new URL('../index.html', import.meta.url), 'utf8');
  files.set('index.html', Buffer.from(applyIndexBlocks(html, bootLogo), 'utf8'));
  return { files, bootLogo, source };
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
      if (path !== 'index.html') total += data.length;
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

// @vitest-environment node
// The brand assets: the pinned source, the deterministic generator, every shipped icon, the manifest and index.html.
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import sharp from 'sharp';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  ANY_SIZES,
  APPLE_TOUCH_SIZES,
  BOOT_LOGO,
  BRAND,
  FAVICON_SIZES,
  MASKABLE_SIZES,
  SAFE_RADIUS,
  SOURCE_PATH,
  SOURCE_SHA256,
  SOURCE_SIZE,
  STARTUP_DEVICES,
  startupFileName,
  startupMedia,
} from './brand.mjs';
import { STARTUP_END, STARTUP_START, buildIco, maxContentRadius, renderAll, startupLinks } from './render-icons.mjs';

const root = join(import.meta.dirname, '..');
const read = (path) => readFileSync(join(root, path));
const text = (path) => readFileSync(join(root, path), 'utf8');
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const hex = (rgb) => `#${rgb.map((v) => v.toString(16).padStart(2, '0')).join('')}`;

async function raw(path) {
  const { data, info } = await sharp(read(path)).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  return { data, width: info.width, height: info.height };
}
const cornerOffsets = (w, h) => [0, (w - 1) * 3, (h - 1) * w * 3, ((h - 1) * w + (w - 1)) * 3];

describe('the pinned source logo', () => {
  it('is committed byte-exact with its sha256 pinned here and in docs/BRAND.md', () => {
    const sha = createHash('sha256').update(read(SOURCE_PATH)).digest('hex');
    expect(sha).toBe(SOURCE_SHA256);
    expect(text('docs/BRAND.md')).toContain(SOURCE_SHA256);
  });

  it('is 1254x1254 RGB without an alpha channel', async () => {
    const meta = await sharp(read(SOURCE_PATH)).metadata();
    expect([meta.width, meta.height, meta.channels, meta.hasAlpha]).toEqual([SOURCE_SIZE, SOURCE_SIZE, 3, false]);
  });

  it('carries no text chunk and no metadata beyond colour space, resolution and Exif geometry', () => {
    const buffer = read(SOURCE_PATH);
    expect(buffer.subarray(0, 8).equals(PNG_SIGNATURE)).toBe(true);
    const chunks = [];
    for (let at = 8; at < buffer.length; ) {
      chunks.push(buffer.toString('latin1', at + 4, at + 8));
      at += 12 + buffer.readUInt32BE(at);
    }
    for (const type of new Set(chunks)) expect(['IHDR', 'sRGB', 'eXIf', 'pHYs', 'iDOT', 'IDAT', 'IEND']).toContain(type);
    // Exif is 132 bytes of resolution and pixel-size tags: no GPS, make, model, software, date or free text.
    const exifAt = buffer.indexOf('eXIf');
    const exif = buffer.subarray(exifAt + 4, exifAt + 4 + buffer.readUInt32BE(exifAt - 4));
    expect(exif.length).toBeLessThan(200);
    expect(exif.toString('latin1')).not.toMatch(/[A-Za-z]{4,}/);
  });

  it('has the background the brand constants say (median of the border pixels)', async () => {
    const { data, width } = await raw(SOURCE_PATH);
    const border = [[], [], []];
    for (let y = 0; y < width; y += 1) {
      for (let x = 0; x < width; x += 1) {
        if (x >= 40 && y >= 40 && x < width - 40 && y < width - 40) continue;
        for (let c = 0; c < 3; c += 1) border[c].push(data[(y * width + x) * 3 + c]);
      }
    }
    const median = border.map((values) => values.sort((a, b) => a - b)[values.length >> 1]);
    expect(median).toEqual(BRAND.bgRgb);
    expect(hex(median)).toBe(BRAND.bg);
    expect(hex(BRAND.mintRgb)).toBe(BRAND.mint);
    expect(hex(BRAND.goldRgb)).toBe(BRAND.gold);
  });
});

describe('the generator', () => {
  let first;
  let second;
  beforeAll(async () => {
    [first, second] = await Promise.all([renderAll(), renderAll()]);
  }, 240_000);

  it('gives byte-identical files when run twice', () => {
    expect([...second.files.keys()]).toEqual([...first.files.keys()]);
    for (const [path, data] of first.files) expect(second.files.get(path)?.equals(data), path).toBe(true);
  });

  it('renders every file the app ships', () => {
    const paths = [...first.files.keys()];
    for (const size of ANY_SIZES) expect(paths).toContain(`public/icon-${size}.png`);
    for (const size of MASKABLE_SIZES) expect(paths).toContain(`public/icon-maskable-${size}.png`);
    for (const path of ['public/apple-touch-icon.png', 'public/favicon.ico', 'public/favicon-16.png', 'public/favicon-32.png', 'public/og-image.png', 'index.html']) {
      expect(paths).toContain(path);
    }
    for (const device of STARTUP_DEVICES) expect(paths).toContain(`public/${startupFileName(device)}`);
  });

  it('keeps the boot logo within its byte budget', () => {
    expect(first.bootLogo.length).toBeLessThanOrEqual(BOOT_LOGO.maxBytes);
  });
});

const pngFiles = () => {
  const out = readdirSync(join(root, 'public')).filter((f) => f.endsWith('.png')).map((f) => `public/${f}`);
  for (const f of readdirSync(join(root, 'public/splash'))) out.push(`public/splash/${f}`);
  return out;
};

describe('every shipped raster', () => {
  it('is a real PNG, opaque (no alpha: iOS fills transparency with black), with its corners on the logo background', async () => {
    const files = pngFiles();
    expect(files.length).toBeGreaterThanOrEqual(ANY_SIZES.length + MASKABLE_SIZES.length + 2 + 2 + 1 + STARTUP_DEVICES.length);
    for (const path of files) {
      expect(read(path).subarray(0, 8).equals(PNG_SIGNATURE), path).toBe(true);
      const meta = await sharp(read(path)).metadata();
      expect(meta.hasAlpha, `${path} must be opaque`).toBe(false);
      const { data, width, height } = await raw(path);
      for (const at of cornerOffsets(width, height)) {
        for (let c = 0; c < 3; c += 1) expect(Math.abs(data[at + c] - BRAND.bgRgb[c]), `${path} corner`).toBeLessThanOrEqual(3);
      }
    }
  }, 120_000);

  it('has the dimensions its name says', async () => {
    const expected = new Map();
    for (const size of ANY_SIZES) expected.set(`public/icon-${size}.png`, [size, size]);
    for (const size of MASKABLE_SIZES) expected.set(`public/icon-maskable-${size}.png`, [size, size]);
    expected.set('public/apple-touch-icon.png', [180, 180]);
    expected.set('public/apple-touch-icon-167.png', [167, 167]);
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

describe('maskable icons', () => {
  it.each(MASKABLE_SIZES)('%i: every picture pixel sits inside the central circle (radius 0.4 x width)', async (size) => {
    const { data, width } = await raw(`public/icon-maskable-${size}.png`);
    expect(width).toBe(size);
    expect(maxContentRadius(data, width)).toBeLessThanOrEqual(SAFE_RADIUS * size);
  });

  it('keeps the whole logo: scaled, not cropped (ring and coin both present)', async () => {
    const { data, width } = await raw('public/icon-maskable-512.png');
    expect(maxContentRadius(data, width)).toBeGreaterThan(0.36 * width); // the content nearly fills the safe circle
  });

  it('the any icons are the full-bleed logo (content reaches past the safe circle)', async () => {
    const { data, width } = await raw('public/icon-512.png');
    expect(maxContentRadius(data, width)).toBeGreaterThan(SAFE_RADIUS * width);
  });
});

describe('manifest', () => {
  const manifest = JSON.parse(text('public/manifest.webmanifest'));
  it('uses the brand background for theme and background colour', () => {
    expect(manifest.theme_color).toBe(BRAND.bg);
    expect(manifest.background_color).toBe(BRAND.bg);
  });

  it('lists any 48..512 and maskable 192 and 512', () => {
    const summary = manifest.icons.map((i) => `${i.purpose}:${i.sizes}`);
    expect(summary).toEqual([
      ...ANY_SIZES.map((s) => `any:${s}x${s}`),
      ...MASKABLE_SIZES.map((s) => `maskable:${s}x${s}`),
    ]);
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
    expect(existsSync(join(root, 'public/apple-touch-icon.png'))).toBe(true);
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

describe('maxContentRadius', () => {
  it('finds the farthest pixel that differs from the background', () => {
    const w = 9;
    const buf = Buffer.alloc(w * w * 3);
    for (let i = 0; i < w * w; i += 1) buf.set(BRAND.bgRgb, i * 3);
    expect(maxContentRadius(buf, w)).toBe(0);
    buf.set([200, 200, 200], (4 * w + 8) * 3); // 4 px right of the centre pixel
    expect(maxContentRadius(buf, w)).toBeCloseTo(4);
    buf.set([BRAND.bgRgb[0] + 4, BRAND.bgRgb[1], BRAND.bgRgb[2]], 0); // noise inside the threshold is ignored
    expect(maxContentRadius(buf, w)).toBeCloseTo(4);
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
    for (const name of ['/favicon.ico', '/favicon-32.png', '/favicon-16.png', '/apple-touch-icon.png', '/icon-152.png', '/apple-touch-icon-167.png', '/manifest.webmanifest']) {
      expect(refs).toContain(name);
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
  it('documents the palette, source and regeneration', () => {
    const doc = text('docs/BRAND.md');
    for (const value of [BRAND.bg, BRAND.mint, BRAND.gold, 'npm run icons']) expect(doc).toContain(value);
  });

  it('has no old svg icon and nothing in the app refers to one', () => {
    expect(existsSync(join(root, 'public/icon.svg'))).toBe(false);
    for (const path of ['index.html', 'public/manifest.webmanifest', 'vite.config.ts', 'scripts/offline-proof.mjs']) {
      expect(text(path), path).not.toMatch(/icon\.svg|#0f1115/);
    }
  });

  it('keeps personal data out of the brand notes', () => {
    const doc = text('docs/BRAND.md');
    expect(doc).not.toMatch(/@[a-z0-9-]+\.(com|net|org)/i);
    expect(doc).toContain('provided by the owner on 2026-12-29');
  });
});

describe('apple touch sizes', () => {
  it('are all linked', () => {
    for (const size of APPLE_TOUCH_SIZES) expect(text('index.html')).toContain(`sizes="${size}x${size}"`);
  });
});

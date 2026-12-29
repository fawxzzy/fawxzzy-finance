import { readFile, writeFile } from 'node:fs/promises';
import sharp from 'sharp';

const svg = await readFile(new URL('../public/icon.svg', import.meta.url));
const out = (name) => new URL(`../public/${name}`, import.meta.url);

for (const [name, size] of [
  ['icon-192.png', 192],
  ['icon-512.png', 512],
  ['apple-touch-icon.png', 180],
]) {
  await writeFile(out(name), await sharp(svg, { density: 384 }).resize(size, size).png().toBuffer());
}

// Maskable: full-bleed background, artwork inside the 80% safe zone.
const inner = await sharp(svg, { density: 384 }).resize(384, 384).png().toBuffer();
await writeFile(
  out('icon-maskable-512.png'),
  await sharp({ create: { width: 512, height: 512, channels: 4, background: '#0f1115' } })
    .composite([{ input: inner, gravity: 'centre' }])
    .png()
    .toBuffer(),
);

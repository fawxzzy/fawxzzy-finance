// Every image URL the app shell names on screen: src/**/*.{ts,tsx,css} outside tests (src, srcSet, url(), string
// literals) and the <img> tags of index.html (the inline boot logo is a data: URI and needs no file). Every one of them
// must be in the service worker precache, or that image is blank offline (failure 18: a 4x srcSet entry was left out
// of the precache, so the logo vanished offline on dpr 3 phones). scripts/sw-offline.test.ts checks the built sw.js.
//
// Head links are not shell images: favicons are tab chrome, apple-touch icons and iOS launch images are read by the OS
// at install / launch (vite.config.ts says which are left out of the precache and why).
import { readFileSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';

const IMAGE_URL = /(?<![\w.:/-])\/[A-Za-z0-9._/-]+\.(?:png|svg|webp|jpe?g|gif|ico|avif)\b/g;
const SOURCE_FILE = /\.(?:ts|tsx|css)$/;
const TEST_FILE = /\.test\.(?:ts|tsx)$/;

/** Root-relative image URLs in a piece of source text, in order, without duplicates. srcSet entries count one by one. */
export function imageUrlsIn(text) {
  return [...new Set(String(text).match(IMAGE_URL) ?? [])];
}

/** The src attributes of <img> tags in an HTML page that point at a file (data: URIs are skipped). */
export function imgTagUrlsIn(html) {
  const out = [];
  for (const [, attrs] of String(html).matchAll(/<img\b([^>]*)>/gi)) {
    for (const [, name, value] of attrs.matchAll(/\b(src|srcset)="([^"]*)"/gi)) {
      if (/^data:/i.test(value)) continue;
      const urls = name.toLowerCase() === 'srcset' ? value.split(',').map((part) => part.trim().split(/\s+/)[0]) : [value];
      for (const url of urls) if (url && !out.includes(url)) out.push(url);
    }
  }
  return out;
}

function walk(dir) {
  const files = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) files.push(...walk(path));
    else if (SOURCE_FILE.test(entry.name) && !TEST_FILE.test(entry.name)) files.push(path);
  }
  return files;
}

/** Map of image URL to the files that name it, for the shell under `root` (the repo root). */
export function shellImageUrls(root) {
  const found = new Map();
  const note = (url, where) => found.set(url, [...(found.get(url) ?? []), where]);
  for (const file of walk(join(root, 'src'))) {
    for (const url of imageUrlsIn(readFileSync(file, 'utf8'))) note(url, relative(root, file).replaceAll('\\', '/'));
  }
  for (const url of imgTagUrlsIn(readFileSync(join(root, 'index.html'), 'utf8'))) note(url, 'index.html');
  return found;
}

import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const SELF = 'scripts/privacy-check.mjs';
const SELF_TEST = 'scripts/privacy-check.test.mjs';

export function luhnValid(digits) {
  let sum = 0;
  let double = false;
  for (let i = digits.length - 1; i >= 0; i -= 1) {
    let d = digits.charCodeAt(i) - 48;
    if (double) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
    double = !double;
  }
  return sum % 10 === 0;
}

export function checkFileName(name) {
  return /FINDINGS/i.test(name) ? ['file name matches FINDINGS'] : [];
}

const HEX = /[0-9a-f]/i;

/**
 * True when the digit run is part of one unbroken hex word of 40+ characters with at least one letter
 * (a sha1/sha256 digest, as in the migration hashes in docs/DATABASE.md). Such a run is not a card
 * number; a run with spaces or dashes, or in a shorter word, is still checked.
 */
export function insideHexDigest(text, start, end, digestLengths) {
  if (/[ -]/.test(text.slice(start, end))) return false;
  let left = start;
  let right = end;
  while (left > 0 && HEX.test(text[left - 1])) left -= 1;
  while (right < text.length && HEX.test(text[right])) right += 1;
  if (left > 0 && /\w/.test(text[left - 1])) return false;
  if (right < text.length && /\w/.test(text[right])) return false;
  const word = text.slice(left, right);
  if (digestLengths !== undefined && !digestLengths.includes(word.length)) return false;
  return word.length >= 40 && /[a-f]/i.test(word);
}

const DIGEST_LENGTHS = [40, 64, 128];

function hasLuhnWindow(run) {
  for (let size = 13; size <= 19; size += 1) {
    for (let at = 0; at + size <= run.length; at += 1) {
      const window = run.slice(at, at + size);
      // A window of one repeated digit (0000...) is Luhn-valid but is padding, not a card.
      if (!/^(\d)\1+$/.test(window) && luhnValid(window)) return true;
    }
  }
  return false;
}

export function checkContent(text) {
  const problems = [];
  for (const m of text.matchAll(/(?<![\d])\d(?:[ -]?\d){12,18}(?![\d])/g)) {
    if (insideHexDigest(text, m.index, m.index + m[0].length, DIGEST_LENGTHS)) continue;
    const digits = m[0].replace(/[ -]/g, '');
    if (digits.length >= 13 && digits.length <= 19 && luhnValid(digits)) {
      problems.push('Luhn-valid card number');
    }
  }
  // A card number glued to a longer digit run (20+ digits in a row) is not seen as one number above, so
  // every 13..19 digit window inside such a run is checked too. A run inside a hex digest stays exempt.
  for (const m of text.matchAll(/\d{20,}/g)) {
    // Here only a word of an exact digest size (sha1, sha256, sha512) is exempt: a card number can hide in any other long hex-looking word.
    if (insideHexDigest(text, m.index, m.index + m[0].length, DIGEST_LENGTHS)) continue;
    if (hasLuhnWindow(m[0])) problems.push('Luhn-valid card number inside a long digit run');
  }
  if (/(?<!\d)\d{3}-\d{2}-\d{4}(?!\d)/.test(text)) problems.push('SSN pattern');
  if (
    /\b(?:account|routing)\b[^\n]{0,40}?(?<!\d)\d{9,}(?!\d)/i.test(text) ||
    /(?<!\d)\d{9,}(?!\d)[^\n]{0,40}?\b(?:account|routing)\b/i.test(text)
  ) {
    problems.push('9+ digit run next to account/routing');
  }
  return problems;
}

export function scan(files, read) {
  const failures = [];
  for (const file of files) {
    for (const p of checkFileName(file)) failures.push(`${file}: ${p}`);
    if (file === SELF || file === SELF_TEST) continue;
    let text;
    try {
      text = read(file);
    } catch {
      continue;
    }
    if (text.includes('\0')) continue;
    for (const p of checkContent(text)) failures.push(`${file}: ${p}`);
  }
  return failures;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const files = execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], {
    encoding: 'utf8',
  })
    .split('\0')
    .filter(Boolean);
  const failures = scan(files, (f) => readFileSync(f, 'utf8'));
  if (failures.length > 0) {
    console.error(`privacy:check failed:\n${failures.join('\n')}`);
    process.exit(1);
  }
  console.log(`privacy:check ok (${files.length} files)`);
}

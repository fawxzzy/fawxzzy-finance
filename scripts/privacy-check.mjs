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

export function checkContent(text) {
  const problems = [];
  for (const m of text.matchAll(/(?<![\d])\d(?:[ -]?\d){12,18}(?![\d])/g)) {
    const digits = m[0].replace(/[ -]/g, '');
    if (digits.length >= 13 && digits.length <= 19 && luhnValid(digits)) {
      problems.push('Luhn-valid card number');
    }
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

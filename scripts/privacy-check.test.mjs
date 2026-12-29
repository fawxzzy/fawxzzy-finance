import { describe, expect, it } from 'vitest';
import { checkContent, checkFileName, luhnValid, scan } from './privacy-check.mjs';

// Well-known public test card numbers, not real accounts.
const VISA_TEST = '4111111111111111';

describe('luhnValid', () => {
  it('accepts a valid number', () => expect(luhnValid(VISA_TEST)).toBe(true));
  it('rejects an invalid number', () => expect(luhnValid('4111111111111112')).toBe(false));
});

describe('checkFileName', () => {
  it('flags FINDINGS in any case', () => {
    expect(checkFileName('docs/old_findings.md')).toHaveLength(1);
    expect(checkFileName('OLD_BILL_TRACKING_FINDINGS.md')).toHaveLength(1);
  });
  it('passes normal names', () => expect(checkFileName('src/App.tsx')).toEqual([]));
});

describe('checkContent', () => {
  it('flags a Luhn-valid card number, plain and spaced', () => {
    expect(checkContent(`card ${VISA_TEST}`)).toContain('Luhn-valid card number');
    expect(checkContent('card 4111 1111 1111 1111')).toContain('Luhn-valid card number');
  });
  it('ignores a Luhn-invalid long number', () => {
    expect(checkContent('id 4111111111111112')).toEqual([]);
  });
  it('ignores a Luhn-valid run inside a sha256 digest, but not in a short or non-hex word', () => {
    const digest = `a2f03ded8b091b276ac271f31bfef70e5414071a9c3814ac${VISA_TEST}`; // 64 hex chars
    expect(digest.length).toBe(64);
    expect(checkContent(`sha256 ${digest}`)).toEqual([]);
    // A long hex-looking word that is not a digest size (here 66) is no longer exempt.
    expect(checkContent(`sha256 ${digest}00`)).toContain('Luhn-valid card number');
    expect(checkContent(`id abc${VISA_TEST}`)).toContain('Luhn-valid card number');
    expect(checkContent(`x zz${'a'.repeat(40)}${VISA_TEST}`)).toContain('Luhn-valid card number');
    expect(checkContent(`sha256 ${'a'.repeat(40)} ${VISA_TEST}`)).toContain('Luhn-valid card number');
  });
  it('flags a Luhn-valid card number glued to a longer digit run, but not the same run without it', () => {
    // Built with repeat so no literal card number sits in the repo outside this exempt file.
    const clean = 'x a ' + '11111357924682376869';
    expect(checkContent(clean)).toEqual([]); // 20 digits, no Luhn-valid 13..19 window
    expect(checkContent('x a' + '0'.repeat(39) + VISA_TEST)).toContain('Luhn-valid card number inside a long digit run');
    expect(checkContent(clean + VISA_TEST)).toContain('Luhn-valid card number inside a long digit run');
    expect(checkContent('x a ' + VISA_TEST + '11111357924682376869')).toContain('Luhn-valid card number inside a long digit run');
    expect(checkContent('pad ' + '0'.repeat(40))).toEqual([]); // zero padding alone is not a card
  });
  it('keeps a sha256 digest exempt even with a long digit run in it', () => {
    const digest = 'a2f03ded8b091b27' + '1357924680'.repeat(2) + VISA_TEST + '6ac271f31bfe'; // 64 hex chars
    expect(checkContent(`sha256 ${digest}`)).toEqual([]);
  });
  it('ignores digit runs outside 13-19 length', () => {
    expect(checkContent('n 411111111111')).toEqual([]);
  });
  it('flags an SSN pattern', () => {
    expect(checkContent('ssn 123-45-6789')).toContain('SSN pattern');
  });
  it('flags 9+ digits after account or routing', () => {
    expect(checkContent('routing: 123456789')).toHaveLength(1);
    expect(checkContent('Account number 1234567890')).toHaveLength(1);
  });
  it('flags 9+ digits before account', () => {
    expect(checkContent('1234567890 is the account')).toHaveLength(1);
  });
  it('ignores long digits with no account words, and short digits with them', () => {
    expect(checkContent('timestamp 1700000000')).toEqual([]);
    expect(checkContent('account 1234')).toEqual([]);
  });
});

describe('scan', () => {
  const files = { 'a.md': 'ok', 'b.md': 'ssn 123-45-6789', 'FINDINGS.md': 'x' };
  it('reports each failing file and skips clean ones', () => {
    const failures = scan(Object.keys(files), (f) => files[f]);
    expect(failures).toEqual(['b.md: SSN pattern', 'FINDINGS.md: file name matches FINDINGS']);
  });
});

import { describe, expect, it } from 'vitest';
import {
  BILL_COLOR_NAMES,
  BILL_ICONS,
  billColor,
  billColorNameOf,
  billIconLabel,
  billIconOf,
  cleanNotes,
  hasLook,
  lookOf,
  ownColorOf,
  isBillColor,
  isBillIcon,
  MAX_NOTES_LENGTH,
} from '../billStyle';

describe('bill colour', () => {
  it('uses the bill own palette name when it has one', () => {
    expect(billColor({ id: 'a', color: 'teal' })).toBe('var(--cal-teal)');
  });
  it('accepts a #hex colour as is', () => {
    expect(billColor({ id: 'a', color: '#1a2b3c' })).toBe('#1a2b3c');
    expect(billColor({ id: 'a', color: '#abc' })).toBe('#abc');
  });
  it('falls back to a colour picked from the id, the same every time, for none or an unknown value', () => {
    const fromId = billColor({ id: 'sample-rent' });
    expect(fromId).toMatch(/^var\(--cal-[a-z]+\)$/);
    expect(billColor({ id: 'sample-rent' })).toBe(fromId);
    expect(billColor({ id: 'sample-rent', color: 'not-a-color' })).toBe(fromId);
    expect(billColor({ id: 'sample-rent', color: '' })).toBe(fromId);
    expect(billColor({ id: 'sample-rent', color: 7 })).toBe(fromId);
  });
  it('every palette name is valid and listed once', () => {
    expect(new Set(BILL_COLOR_NAMES).size).toBe(BILL_COLOR_NAMES.length);
    for (const name of BILL_COLOR_NAMES) expect(isBillColor(name)).toBe(true);
    expect(isBillColor('mauve')).toBe(false);
    expect(isBillColor(undefined)).toBe(false);
  });
  it('reads a valid colour name only', () => {
    expect(billColorNameOf({ color: 'pink' })).toBe('pink');
    expect(billColorNameOf({ color: '#fff' })).toBeNull();
    expect(billColorNameOf({})).toBeNull();
  });
});

describe('bill icon', () => {
  it('lists unique ids with a label each', () => {
    expect(new Set(BILL_ICONS.map((icon) => icon.id)).size).toBe(BILL_ICONS.length);
    for (const icon of BILL_ICONS) {
      expect(isBillIcon(icon.id)).toBe(true);
      expect(billIconLabel(icon.id)).toBe(icon.label);
      expect(icon.label.length).toBeGreaterThan(0);
    }
  });
  it('treats a value outside the set as none', () => {
    expect(isBillIcon('rocket')).toBe(false);
    expect(billIconOf({ icon: 'rocket' })).toBeNull();
    expect(billIconOf({})).toBeNull();
    expect(billIconOf({ icon: 'phone' })).toBe('phone');
  });
});

describe('cleanNotes', () => {
  it('trims, and empty text means no notes', () => {
    expect(cleanNotes('  hello  ')).toBe('hello');
    expect(cleanNotes('   ')).toBeUndefined();
    expect(cleanNotes('')).toBeUndefined();
  });
  it('cuts to the maximum length', () => {
    expect(cleanNotes('x'.repeat(MAX_NOTES_LENGTH + 40))?.length).toBe(MAX_NOTES_LENGTH);
  });
});

describe('shared look helpers (paychecks and set-asides)', () => {
  it('ownColorOf gives a palette var or a stored hex, and null for none or junk', () => {
    expect(ownColorOf({ color: 'teal' })).toBe('var(--cal-teal)');
    expect(ownColorOf({ color: '#abc' })).toBe('#abc');
    expect(ownColorOf({})).toBeNull();
    expect(ownColorOf({ color: 'url(javascript:1)' })).toBeNull();
  });
  it('hasLook is true for a valid icon or colour only; lookOf leaves absent fields off', () => {
    expect(hasLook({})).toBe(false);
    expect(hasLook({ icon: 'rocket', color: 'mauve' })).toBe(false);
    expect(hasLook({ icon: 'home' })).toBe(true);
    expect(hasLook({ color: '#1a73e8' })).toBe(true);
    expect(lookOf({ id: 'a' })).toEqual({ id: 'a' });
    expect(lookOf({ id: 'a', icon: 'home' }, 'red')).toEqual({ id: 'a', icon: 'home', fallback: 'red' });
  });
});

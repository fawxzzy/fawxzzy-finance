import { describe, expect, it } from 'vitest';
import { assertCents, formatCents, roundHalfAway, scaleCents, sumCents } from '../money';

describe('formatCents', () => {
  it.each([
    [123456, '$1,234.56'],
    [0, '$0.00'],
    [5, '$0.05'],
    [99999, '$999.99'],
    [100000000, '$1,000,000.00'],
    [-1200, '-$12.00'],
    [-5, '-$0.05'],
  ])('formats %i as %s', (cents, text) => {
    expect(formatCents(cents)).toBe(text);
  });

  it('refuses fractional cents', () => {
    expect(() => formatCents(1.5)).toThrow(RangeError);
    expect(assertCents(7)).toBe(7);
  });
});

describe('rounding', () => {
  it('rounds halves away from zero', () => {
    expect(roundHalfAway(2.5)).toBe(3);
    expect(roundHalfAway(-2.5)).toBe(-3);
    expect(roundHalfAway(2.4)).toBe(2);
    expect(roundHalfAway(-2.4)).toBe(-2);
  });

  it('scales and sums cents', () => {
    expect(scaleCents(1000, 1, 3)).toBe(333);
    expect(scaleCents(1000, 2, 3)).toBe(667);
    expect(scaleCents(-1000, 2, 3)).toBe(-667);
    expect(sumCents([100, 250, -50])).toBe(300);
    expect(sumCents([])).toBe(0);
  });
});

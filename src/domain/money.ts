// Money is integer cents everywhere. Display formatting and rounding helpers only; no floats are stored.
import type { Cents } from './types';

export function assertCents(value: number): Cents {
  if (!Number.isSafeInteger(value)) throw new RangeError(`Not integer cents: ${value}`);
  return value;
}

/** "$1,234.56"; negative amounts read "-$12.00". */
export function formatCents(cents: Cents): string {
  assertCents(cents);
  const abs = Math.abs(cents);
  const dollars = Math.floor(abs / 100)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const rest = String(abs % 100).padStart(2, '0');
  return `${cents < 0 ? '-' : ''}$${dollars}.${rest}`;
}

/** Round to a whole number, halves away from zero (so -2.5 becomes -3, like 2.5 becomes 3). */
export function roundHalfAway(value: number): number {
  return value < 0 ? -Math.round(-value) : Math.round(value);
}

/** `amount * numerator / denominator` rounded to whole cents. */
export function scaleCents(amount: Cents, numerator: number, denominator: number): Cents {
  return roundHalfAway((amount * numerator) / denominator);
}

export function sumCents(values: readonly Cents[]): Cents {
  return values.reduce((total, value) => total + value, 0);
}

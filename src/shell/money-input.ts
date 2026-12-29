// Parsing and formatting of the amount a person types. Integer cents only, no floating point.
import type { Cents } from '../domain';

/** "900", "900.5", "$1,234.56" -> cents. Null when it is not a plain amount with at most two decimals. */
export function parseMoneyInput(text: string): Cents | null {
  const cleaned = text.trim().replace(/^\$/, '').replace(/,/g, '');
  const match = /^(\d{1,9})(?:\.(\d{0,2}))?$/.exec(cleaned);
  if (!match) return null;
  const dollars = Number(match[1]);
  const cents = Number((match[2] ?? '').padEnd(2, '0'));
  return dollars * 100 + cents;
}

/** 90000 -> "900.00" (the editable form of an amount, no currency sign or separators). */
export function centsToInput(cents: Cents): string {
  const abs = Math.abs(cents);
  return `${cents < 0 ? '-' : ''}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, '0')}`;
}

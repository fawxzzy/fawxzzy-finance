// The look a bill can be given: an icon and a colour, each picked from a fixed set, plus free-text notes.
// Pure data and checks, no drawing: the colours are drawn from `--cal-<name>` (calendar.css) and the icons
// by src/ui/BillIcon.tsx. A stored value outside these sets (older or hand-edited data) reads as "none".
import type { Bill } from './types';

/** Colours a bill can have, by name. */
export const BILL_COLOR_NAMES = ['blue', 'green', 'amber', 'red', 'purple', 'teal', 'pink', 'slate'] as const;
export type BillColorName = (typeof BILL_COLOR_NAMES)[number];

export const BILL_COLOR_LABEL: Record<BillColorName, string> = {
  blue: 'Blue',
  green: 'Green',
  amber: 'Amber',
  red: 'Red',
  purple: 'Purple',
  teal: 'Teal',
  pink: 'Pink',
  slate: 'Slate',
};

/** Icons a bill can have, by id. The label is what a screen reader hears. */
export const BILL_ICONS = [
  { id: 'home', label: 'Home' },
  { id: 'car', label: 'Car' },
  { id: 'bolt', label: 'Power' },
  { id: 'water', label: 'Water' },
  { id: 'phone', label: 'Phone' },
  { id: 'wifi', label: 'Internet' },
  { id: 'card', label: 'Card or loan' },
  { id: 'shield', label: 'Insurance' },
  { id: 'play', label: 'Subscription' },
  { id: 'cart', label: 'Shopping' },
  { id: 'heart', label: 'Health' },
  { id: 'book', label: 'School' },
] as const;
export type BillIconId = (typeof BILL_ICONS)[number]['id'];

const HEX_COLOR = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;

function hashText(text: string): number {
  let hash = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

/**
 * The colour a bill is drawn in. A bill can carry its own `color` (a palette name or a #hex, set by the
 * bill form); without one, the colour is picked from the palette by the bill's id, so it is the same on
 * every visit and a given bill never changes colour.
 */
export function billColor(bill: Pick<Bill, 'id'> & { color?: unknown }): string {
  const own = typeof bill.color === 'string' ? bill.color.trim() : '';
  if ((BILL_COLOR_NAMES as readonly string[]).includes(own)) return `var(--cal-${own})`;
  if (HEX_COLOR.test(own)) return own;
  return `var(--cal-${BILL_COLOR_NAMES[hashText(bill.id) % BILL_COLOR_NAMES.length]})`;
}

export const MAX_NOTES_LENGTH = 500;

export function isBillColor(value: unknown): value is BillColorName {
  return typeof value === 'string' && (BILL_COLOR_NAMES as readonly string[]).includes(value);
}

/** A colour a bill record may carry: a named one, or a stored #hex (older or imported data). Kept as is on save. */
export function isStoredBillColor(value: unknown): value is string {
  return isBillColor(value) || (typeof value === 'string' && HEX_COLOR.test(value.trim()));
}

export function isBillIcon(value: unknown): value is BillIconId {
  return typeof value === 'string' && BILL_ICONS.some((icon) => icon.id === value);
}

export function billIconLabel(id: BillIconId): string {
  return BILL_ICONS.find((icon) => icon.id === id)?.label ?? id;
}

/** The bill's icon id when it has a valid one. */
export function billIconOf(bill: Pick<Bill, 'icon'>): BillIconId | null {
  return isBillIcon(bill.icon) ? bill.icon : null;
}

/** The bill's colour name when it has a valid one. */
export function billColorNameOf(bill: Pick<Bill, 'color'>): BillColorName | null {
  return isBillColor(bill.color) ? bill.color : null;
}

/** Notes trimmed; empty text means "no notes" (the field is left off the record). */
export function cleanNotes(text: string): string | undefined {
  const trimmed = text.trim();
  return trimmed === '' ? undefined : trimmed.slice(0, MAX_NOTES_LENGTH);
}

/** Anything that can carry an icon and a colour: a bill, a paycheck or a set-aside. */
export interface Styled {
  id: string;
  icon?: string | undefined;
  color?: string | undefined;
}

/** Just the icon and colour a record carries, ready to hand to `BillBadge`; fields it lacks are left off. */
export function lookOf(item: Styled, fallback?: string): Styled & { fallback?: string } {
  return {
    id: item.id,
    ...(item.icon !== undefined ? { icon: item.icon } : {}),
    ...(item.color !== undefined ? { color: item.color } : {}),
    ...(fallback !== undefined ? { fallback } : {}),
  };
}

/** The colour a paycheck or set-aside was given (a palette name or a stored #hex), or null when it has none. */
export function ownColorOf(item: { color?: unknown }): string | null {
  const own = typeof item.color === 'string' ? item.color.trim() : '';
  if ((BILL_COLOR_NAMES as readonly string[]).includes(own)) return `var(--cal-${own})`;
  return HEX_COLOR.test(own) ? own : null;
}

/** True when the item has a valid icon or a valid colour of its own (so a badge is worth drawing). */
export function hasLook(item: { icon?: unknown; color?: unknown }): boolean {
  return isBillIcon(item.icon) || ownColorOf(item) !== null;
}

// The bill icons (ids and labels live in src/domain/billStyle.ts). Line icons on a 24px grid, drawn in the
// current text colour; a tinted badge (`BillBadge`) puts one in the bill's colour. Decorative: the row
// beside it always carries the bill's name, so the svg is hidden from screen readers.
import type { ReactNode } from 'react';
import './bill-badge.css';
import { billColor, billColorNameOf, billIconOf, ownColorOf, type BillIconId, type Styled } from '../domain';

const PATHS: Record<BillIconId, ReactNode> = {
  home: (
    <>
      <path d="M3 11 12 4l9 7" />
      <path d="M5 10v10h14V10M10 20v-6h4v6" />
    </>
  ),
  car: (
    <>
      <path d="M5 16V11l2-5h10l2 5v5M3 16h18v3H3z" />
      <circle cx="7.5" cy="16" r="0.8" />
      <circle cx="16.5" cy="16" r="0.8" />
    </>
  ),
  bolt: <path d="M13 2 4 14h7l-1 8 9-12h-7z" />,
  water: <path d="M12 3s6 6.5 6 11a6 6 0 0 1-12 0c0-4.5 6-11 6-11z" />,
  phone: (
    <>
      <rect x="7" y="2.5" width="10" height="19" rx="2" />
      <path d="M11 18.5h2" />
    </>
  ),
  wifi: (
    <>
      <path d="M3 9a14 14 0 0 1 18 0M6 12.5a9.5 9.5 0 0 1 12 0M9 16a5 5 0 0 1 6 0" />
      <circle cx="12" cy="19" r="0.8" />
    </>
  ),
  card: (
    <>
      <rect x="2.5" y="5" width="19" height="14" rx="2" />
      <path d="M2.5 10h19M6 15h4" />
    </>
  ),
  shield: <path d="M12 3 5 6v6c0 4.5 3 7.5 7 9 4-1.5 7-4.5 7-9V6z" />,
  play: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="m10 8.5 6 3.5-6 3.5z" />
    </>
  ),
  cart: (
    <>
      <path d="M3 4h2.5l2 11h10l2-8H7" />
      <circle cx="9" cy="19" r="1" />
      <circle cx="17" cy="19" r="1" />
    </>
  ),
  heart: <path d="M12 20s-8-5-8-11a4.5 4.5 0 0 1 8-2.5A4.5 4.5 0 0 1 20 9c0 6-8 11-8 11z" />,
  book: (
    <>
      <path d="M4 5.5A2 2 0 0 1 6 4h13v15H6a2 2 0 0 0-2 2z" />
      <path d="M4 19.5V5.5M9 8h6" />
    </>
  ),
};

export function BillIcon({ id, size = 20 }: { id: BillIconId; size?: number }) {
  return (
    <svg
      className="bill-icon"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {PATHS[id]}
    </svg>
  );
}

/**
 * A round badge: the item's icon in its colour. Works for a bill, a paycheck or a set-aside (anything with
 * an id, an icon and a colour). Shows nothing when it has neither an icon nor a colour of its own (a plain
 * row stays plain). With a colour but no icon it shows a solid dot. With no colour of its own a bill takes
 * one from its id; give `fallback` (a CSS colour) for items that should use a fixed one instead.
 */
export function BillBadge({ bill, size = 20, fallback }: { bill: Styled; size?: number; fallback?: string }) {
  const icon = billIconOf(bill);
  if (icon === null && billColorNameOf(bill) === null && ownColorOf(bill) === null) return null;
  const colour = fallback !== undefined ? (ownColorOf(bill) ?? fallback) : billColor(bill);
  return (
    <span className="bill-badge" style={{ ['--badge' as string]: colour }} aria-hidden="true">
      {icon !== null ? <BillIcon id={icon} size={size} /> : <span className="bill-badge-dot" />}
    </span>
  );
}

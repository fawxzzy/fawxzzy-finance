// Presentation facts for one Cycle row: which tags, caption and tone the "How sure each number is"
// table calls for. Text only; every amount and status comes from the domain's CycleLine.
import { addDays, compare, formatShort, type Cycle, type CycleLine, type IsoDate } from '../../domain';
import { parseOccurrenceId } from '../../data/records';

export type RowKind = 'bill' | 'paycheck' | 'setaside' | 'reserve' | 'spending';
export type RowTone = 'normal' | 'amber' | 'muted';

export interface RowFacts {
  kind: RowKind;
  tone: RowTone;
  /** Short tags next to the name: "Unconfirmed", "auto", "Skipped". */
  tags: string[];
  /** Under the amount: what kind of number it is. Confirmed ones read paid / received / logged. */
  caption: string;
  /** Marked paid or received (or logged): drawn solid, apart from expected amounts. */
  confirmed: boolean;
  struck: boolean;
  /** "~" before an estimated date, else "". */
  datePrefix: '~' | '';
  /** One plain sentence for people using a screen reader or hovering. */
  hint: string;
  /** Whether a person can mark this row (bills and paychecks). */
  actionable: boolean;
  /** Not yet marked: can be swiped. */
  pending: boolean;
}

export function rowKind(line: CycleLine): RowKind {
  const parsed = parseOccurrenceId(line.key);
  if (parsed?.kind === 'bill') return 'bill';
  if (parsed?.kind === 'paycheck') return 'paycheck';
  if (line.key.startsWith('reserve:')) return 'reserve';
  if (line.key.startsWith('spend:')) return 'spending';
  return 'setaside';
}

export function describeLine(line: CycleLine): RowFacts {
  const kind = rowKind(line);
  const facts: RowFacts = {
    kind,
    tone: 'normal',
    tags: [],
    caption: 'expected',
    confirmed: line.confirmed,
    struck: false,
    datePrefix: '',
    hint: '',
    actionable: kind === 'bill' || kind === 'paycheck',
    pending: false,
  };
  if (kind === 'setaside') return { ...facts, caption: 'planned', hint: 'Planned transfer, not a bill.' };
  if (kind === 'reserve') return { ...facts, caption: 'saving for it', hint: 'Money set aside for a yearly bill.' };
  if (kind === 'spending') return { ...facts, caption: 'logged', confirmed: true, hint: 'Everyday spending you logged.' };

  const received = kind === 'paycheck';
  switch (line.status) {
    case 'Paid':
    case 'Received':
      return { ...facts, caption: received ? 'received' : 'paid', confirmed: true, hint: received ? 'Marked received.' : 'Marked paid.' };
    case 'AutoMarked':
      return { ...facts, tags: ['auto'], confirmed: false, hint: 'Counted as paid because Auto mark paid is on. Not confirmed.' };
    case 'Skipped':
      return { ...facts, tags: ['Skipped'], caption: 'not counted', struck: true, tone: 'muted', hint: 'Skipped this time. Not counted.' };
    case 'Unconfirmed':
      return {
        ...facts,
        tags: ['Unconfirmed'],
        tone: 'amber',
        pending: true,
        hint: received ? 'Payday passed and it is not marked received.' : 'The date passed and it is not marked paid. Counted as still owed.',
      };
    case 'EstimatedDate':
      return { ...facts, datePrefix: '~', pending: true, hint: 'The date is a guess.' };
    default:
      return { ...facts, pending: true, hint: received ? 'Expected from the template.' : 'Expected from the template.' };
  }
}

/**
 * The parts of a row's subtitle in order (date, moved from, paid on, note), already formatted. The caller joins
 * them with " · ", so a row with no date (set-aside reserves) never starts with a dangling dot (review 2026-12-31).
 */
export function rowSubParts(parts: { dateText: string; movedFromText: string; paidOnText: string; note: string | undefined }): string[] {
  return [
    parts.dateText,
    parts.movedFromText && `moved from ${parts.movedFromText}`,
    parts.paidOnText && `on ${parts.paidOnText}`,
    parts.note ?? '',
  ].filter((part) => part.trim() !== '');
}

/** "Jan 15 – Jan 28" (the last day inside the cycle, not the next payday). */
export function cycleTitle(cycle: Cycle): string {
  return `${formatShort(cycle.start)} – ${formatShort(addDays(cycle.end, -1))}`;
}

export function cycleTiming(cycle: Cycle, today: IsoDate): 'past' | 'current' | 'future' {
  if (compare(cycle.end, today) <= 0) return 'past';
  if (compare(cycle.start, today) > 0) return 'future';
  return 'current';
}

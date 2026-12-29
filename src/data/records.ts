// Builders for OccurrenceRecord: what "marked paid / received / skipped / undone" stores.
// Nothing here guesses: a record exists only because a person marked the occurrence.
import type { Cents, IsoDate, OccurrenceKind, OccurrenceRecord } from '../domain';
import { occurrenceId } from '../domain';

export interface OccurrenceRef {
  kind: OccurrenceKind;
  templateId: string;
  scheduledDate: IsoDate;
}

const ISO_TAIL = /^(.*):(\d{4}-\d{2}-\d{2})$/;

/** Inverse of `occurrenceId`: `${kind}:${templateId}:${scheduledDate}`. Null when it does not parse. */
export function parseOccurrenceId(id: string): OccurrenceRef | null {
  const tail = ISO_TAIL.exec(id);
  if (!tail) return null;
  const head = tail[1] ?? '';
  const colon = head.indexOf(':');
  if (colon <= 0) return null;
  const kind = head.slice(0, colon);
  if (kind !== 'bill' && kind !== 'paycheck' && kind !== 'setaside') return null;
  return { kind, templateId: head.slice(colon + 1), scheduledDate: tail[2] ?? '' };
}

function base(ref: OccurrenceRef, existing: OccurrenceRecord | undefined): OccurrenceRecord {
  return (
    existing ?? {
      id: occurrenceId(ref.kind, ref.templateId, ref.scheduledDate),
      kind: ref.kind,
      templateId: ref.templateId,
      scheduledDate: ref.scheduledDate,
      status: null,
    }
  );
}

/** Marked paid (bills) or received (paychecks) with the real amount and date. */
export function doneRecord(
  ref: OccurrenceRef,
  existing: OccurrenceRecord | undefined,
  actual: { amountCents: Cents; date: IsoDate },
): OccurrenceRecord {
  return {
    ...base(ref, existing),
    status: ref.kind === 'paycheck' ? 'received' : 'paid',
    actualAmountCents: actual.amountCents,
    actualDate: actual.date,
  };
}

/** "Not happening this time": struck through, counts 0. Any earlier actual amount is dropped. */
export function skippedRecord(ref: OccurrenceRef, existing: OccurrenceRecord | undefined): OccurrenceRecord {
  const { actualAmountCents: _amount, actualDate: _date, ...rest } = base(ref, existing);
  return { ...rest, status: 'skipped' };
}

/**
 * Undo a mark. Returns null when the record held nothing else (so it can be deleted), or the record
 * with its status and actual values cleared when it also carries overrides or a note.
 */
export function clearedRecord(existing: OccurrenceRecord): OccurrenceRecord | null {
  if (existing.manual) return null;
  const { actualAmountCents: _amount, actualDate: _date, ...rest } = existing;
  const keepsSomething =
    rest.overrideAmountCents !== undefined || rest.overrideDate !== undefined || rest.note !== undefined;
  return keepsSomething ? { ...rest, status: null } : null;
}

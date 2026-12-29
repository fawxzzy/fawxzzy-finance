// The one mark-paid flow: tap a row to open the sheet (amount and date prefilled, editable), swipe to
// mark with the template values, then say what happened in the in-flow notice with Undo.
// The Cycle and Calendar screens both use this, so a bill is marked the same way everywhere.
import { useState, type ReactNode } from 'react';
import { formatCents, formatShort, type CycleLine, type OccurrenceRecord } from '../../domain';
import { useFinanceState, useFinanceStore } from '../../shell/FinanceProvider';
import type { DoneInput } from '../../shell/store';
import { describeLine } from './describe';
import { MarkSheet } from './MarkSheet';

export interface MarkFlow {
  /** The stored mark for a row, when there is one. */
  recordOf: (line: CycleLine) => OccurrenceRecord | undefined;
  /** Opens the sheet for a row (tap). */
  onOpen: (line: CycleLine) => void;
  /** Marks a row with its template amount and date (swipe). */
  onSwipe: (line: CycleLine) => void;
  /** Render this once, anywhere in the screen: the sheet while one is open, else nothing. */
  sheet: ReactNode;
}

export function useMarkFlow(): MarkFlow {
  const store = useFinanceStore();
  const { data, today } = useFinanceState();
  const [open, setOpen] = useState<CycleLine | null>(null);
  const recordOf = (line: CycleLine) => data.records.find((record) => record.id === line.key);

  /** Saves the mark, then says what happened in the in-flow notice, with Undo. */
  async function markAndAnnounce(line: CycleLine, input: DoneInput): Promise<boolean> {
    const verb = describeLine(line).kind === 'paycheck' ? 'received' : 'paid';
    const ok = await store.markDone(line.key, input);
    if (ok) {
      store.showNotice('info', `${line.name} marked ${verb}: ${formatCents(input.amountCents)} on ${formatShort(input.date)}.`, {
        label: 'Undo',
        run: () => {
          void store.unmark(line.key).then(() => store.dismissNotice());
        },
      });
    }
    return ok;
  }

  const sheet = open ? (
    <MarkSheet
      key={open.key}
      line={open}
      record={recordOf(open)}
      actions={{ done: (_key, input) => markAndAnnounce(open, input), skip: store.skip, unmark: store.unmark }}
      onClose={() => setOpen(null)}
    />
  ) : null;

  return {
    recordOf,
    onOpen: setOpen,
    // Swiping fills in the template amount and date; tapping the row lets the person change them first.
    onSwipe: (line) => void markAndAnnounce(line, { amountCents: line.amountCents, date: line.date ?? today }),
    sheet,
  };
}

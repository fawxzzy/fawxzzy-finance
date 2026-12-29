import { useState, type FormEvent } from 'react';
import { formatCents, formatWithWeekday, isValidIsoDate, type CycleLine, type OccurrenceRecord } from '../../domain';
import { Sheet } from '../../ui/Sheet';
import { InlineNotice } from '../../ui/Notice';
import { centsToInput, parseMoneyInput } from '../../shell/money-input';
import type { DoneInput } from '../../shell/store';
import { describeLine } from './describe';

export interface MarkSheetActions {
  done: (key: string, input: DoneInput) => Promise<boolean>;
  skip: (key: string) => Promise<boolean>;
  unmark: (key: string) => Promise<boolean>;
}

export function MarkSheet({
  line,
  record,
  actions,
  onClose,
}: {
  line: CycleLine;
  record: OccurrenceRecord | undefined;
  actions: MarkSheetActions;
  onClose: () => void;
}) {
  const facts = describeLine(line);
  const received = facts.kind === 'paycheck';
  const confirmedAlready = line.status === 'Paid' || line.status === 'Received';
  const skipped = line.status === 'Skipped';
  const autoMarked = line.status === 'AutoMarked';

  // The amount and date come from the template (or the stored mark when editing); nothing is guessed.
  const [amount, setAmount] = useState(centsToInput(confirmedAlready ? (record?.actualAmountCents ?? line.amountCents) : line.amountCents));
  const [date, setDate] = useState((confirmedAlready ? record?.actualDate : undefined) ?? line.date ?? '');
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const doneVerb = received ? 'received' : 'paid';
  const title = skipped ? 'Skipped' : confirmedAlready ? (received ? 'Received' : 'Paid') : `Mark ${doneVerb}`;

  async function run(action: () => Promise<boolean>) {
    setBusy(true);
    const ok = await action();
    setBusy(false);
    if (ok) onClose();
    else setProblem('Could not save that. Nothing was changed.');
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    const cents = parseMoneyInput(amount);
    if (cents === null) {
      setProblem('Enter the amount like 900.00.');
      return;
    }
    if (!isValidIsoDate(date)) {
      setProblem('Pick the date it happened.');
      return;
    }
    setProblem(null);
    void run(() => actions.done(line.key, { amountCents: cents, date }));
  }

  return (
    <Sheet title={title} onClose={onClose}>
      <p className="sheet-sub">
        <strong>{line.name}</strong>
        {line.date ? ` · due ${formatWithWeekday(line.date)}` : ''}
        <br />
        {skipped ? 'Not happening this time, so it is not counted.' : `${formatCents(line.amountCents)} ${facts.caption}`}
      </p>
      {autoMarked ? (
        <p className="sheet-note">Auto mark paid is on, so this counts as paid without you confirming it. Enter what was really paid to confirm it.</p>
      ) : null}
      {skipped ? (
        <div className="sheet-buttons">
          <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void run(() => actions.unmark(line.key))}>
            Undo skip
          </button>
          <button type="button" className="btn" onClick={onClose}>
            Close
          </button>
        </div>
      ) : (
        <form onSubmit={submit} noValidate>
          <div className="field">
            <label className="field-label" htmlFor="mark-amount">
              Amount {doneVerb}
            </label>
            <input
              id="mark-amount"
              className="input"
              inputMode="decimal"
              autoComplete="off"
              value={amount}
              onChange={(event) => setAmount(event.target.value)}
              aria-describedby="mark-amount-hint"
            />
            <span id="mark-amount-hint" className="field-hint">
              Starts at the template amount. Change it if the real one was different.
            </span>
          </div>
          <label className="field">
            <span className="field-label">Date {doneVerb}</span>
            <input className="input" type="date" value={date} onChange={(event) => setDate(event.target.value)} />
          </label>
          {problem ? <InlineNotice>{problem}</InlineNotice> : null}
          <div className="sheet-buttons">
            <button type="submit" className="btn btn-primary" disabled={busy}>
              {confirmedAlready ? 'Save changes' : autoMarked ? `Confirm ${doneVerb}` : `Mark ${doneVerb}`}
            </button>
            {confirmedAlready ? (
              <button type="button" className="btn" disabled={busy} onClick={() => void run(() => actions.unmark(line.key))}>
                {received ? 'Mark not received' : 'Mark not paid'}
              </button>
            ) : (
              <button type="button" className="btn" disabled={busy} onClick={() => void run(() => actions.skip(line.key))}>
                Skip this time
              </button>
            )}
            <button type="button" className="btn btn-quiet" onClick={onClose}>
              Cancel
            </button>
          </div>
        </form>
      )}
    </Sheet>
  );
}

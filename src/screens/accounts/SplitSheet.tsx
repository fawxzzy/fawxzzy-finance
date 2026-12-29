import { useState, type FormEvent } from 'react';
import { lookOf, type FinanceData, type Paycheck } from '../../domain';
import { BillBadge } from '../../ui/BillIcon';
import { InlineNotice } from '../../ui/Notice';
import { Sheet } from '../../ui/Sheet';
import { splitDraftOf, withSplit } from './model';

/** The two optional parts of a paycheck split: cover this cycle's bills, and where "what is left" goes. */
export function SplitSheet({
  paycheck,
  data,
  onSave,
  onClose,
}: {
  paycheck: Paycheck;
  data: FinanceData;
  onSave: (paycheck: Paycheck) => Promise<boolean>;
  onClose: () => void;
}) {
  const [draft, setDraft] = useState(() => splitDraftOf(paycheck));
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const deposit = data.accounts.find((account) => account.id === paycheck.depositAccountId);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (draft.coverBills && !deposit) {
      setProblem('Pick a deposit account for this paycheck first (Bills, then this paycheck). Bills can only be covered in an account.');
      return;
    }
    setProblem(null);
    setBusy(true);
    const ok = await onSave(withSplit(paycheck, draft));
    setBusy(false);
    if (ok) onClose();
    else setProblem('Could not save that. Nothing was changed.');
  }

  return (
    <Sheet title={`${paycheck.name} split`} onClose={onClose}>
      <p className="sheet-sub">
        <BillBadge bill={lookOf(paycheck)} fallback="rgb(var(--fx-accent))" size={16} />{' '}
        {deposit ? `Lands in ${deposit.nickname}.` : 'No deposit account yet.'} Set-asides are the fixed parts of the split; add them on the Set-asides screen.
      </p>
      <form onSubmit={(event) => void submit(event)} noValidate>
        <label className="acc-check">
          <input
            type="checkbox"
            checked={draft.coverBills}
            onChange={(event) => setDraft((current) => ({ ...current, coverBills: event.target.checked }))}
          />
          <span>
            <span className="field-label">Keep enough to cover this cycle’s bills</span>
            <span className="field-hint">Holds back what the bills paid from {deposit?.nickname ?? 'the deposit account'} add up to.</span>
          </span>
        </label>
        <label className="field">
          <span className="field-label">What is left goes to</span>
          <select
            className="input"
            value={draft.remainderAccountId}
            onChange={(event) => setDraft((current) => ({ ...current, remainderAccountId: event.target.value }))}
          >
            <option value="">{deposit ? `${deposit.nickname} (deposit)` : 'The deposit account'}</option>
            {data.accounts
              .filter((account) => account.id !== paycheck.depositAccountId)
              .map((account) => (
                <option key={account.id} value={account.id}>
                  {account.nickname}
                </option>
              ))}
          </select>
        </label>
        {problem ? <InlineNotice>{problem}</InlineNotice> : null}
        <div className="sheet-buttons">
          <button type="submit" className="btn btn-primary" disabled={busy}>
            Save split
          </button>
          <button type="button" className="btn btn-quiet" onClick={onClose}>
            Cancel
          </button>
        </div>
      </form>
    </Sheet>
  );
}

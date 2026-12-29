import { useId, useState, type FormEvent } from 'react';
import { centsToInput } from '../../shell/money-input';
import { isDebtAccount, type Account, type IsoDate } from '../../domain';
import { InlineNotice } from '../../ui/Notice';
import { Sheet } from '../../ui/Sheet';
import { checkBalanceDraft, withoutBalance } from './model';

/** Type, change or clear the real balance of one account, with the date it was true. */
export function BalanceSheet({
  account,
  today,
  onSave,
  onEditDetails,
  onClose,
}: {
  account: Account;
  today: IsoDate;
  onSave: (account: Account) => Promise<boolean>;
  onEditDetails: () => void;
  onClose: () => void;
}) {
  const debt = isDebtAccount(account);
  const [amount, setAmount] = useState(account.balanceCents === undefined ? '' : centsToInput(account.balanceCents));
  const [asOf, setAsOf] = useState(account.balanceAsOf ?? today);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const hasBalance = account.balanceCents !== undefined;
  const hintId = useId();

  async function run(next: Account) {
    setBusy(true);
    const ok = await onSave(next);
    setBusy(false);
    if (ok) onClose();
    else setProblem('Could not save that. Nothing was changed.');
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    const checked = checkBalanceDraft(account, amount, asOf, today);
    if (!checked.ok) {
      setProblem(checked.problem);
      return;
    }
    setProblem(null);
    void run(checked.account);
  }

  return (
    <Sheet title={`${account.nickname} balance`} onClose={onClose}>
      <form onSubmit={submit} noValidate>
        <div className="field">
          <label className="field-label" htmlFor={`${hintId}-input`}>
            {debt ? 'Amount you owe' : 'Balance'}
          </label>
          <input
            id={`${hintId}-input`}
            className="input"
            inputMode={debt ? 'decimal' : 'text'}
            autoComplete="off"
            placeholder="0.00"
            value={amount}
            onChange={(event) => setAmount(event.target.value)}
            aria-describedby={hintId}
          />
          <span id={hintId} className="field-hint">
            {debt ? 'What is owed right now. Payments you mark paid lower it from here.' : 'What is in the account right now. Update it whenever you want.'}
          </span>
        </div>
        <label className="field">
          <span className="field-label">As of</span>
          <input className="input" type="date" max={today} value={asOf} onChange={(event) => setAsOf(event.target.value)} />
        </label>
        {problem ? <InlineNotice>{problem}</InlineNotice> : null}
        <div className="sheet-buttons">
          <button type="submit" className="btn btn-primary" disabled={busy}>
            Save balance
          </button>
          {hasBalance ? (
            <button type="button" className="btn" disabled={busy} onClick={() => void run(withoutBalance(account))}>
              Clear balance
            </button>
          ) : null}
          <button type="button" className="btn" disabled={busy} onClick={onEditDetails}>
            Edit name, type or digits
          </button>
          <button type="button" className="btn btn-quiet" onClick={onClose}>
            Cancel
          </button>
        </div>
      </form>
    </Sheet>
  );
}

import { useId, useState, type FormEvent } from 'react';
import type { Account, AccountType } from '../../domain';
import { InlineNotice } from '../../ui/Notice';
import { Sheet } from '../../ui/Sheet';
import { ACCOUNT_TYPES, accountUse, checkAccountDraft, describeUse, newAccountId } from './accounts';
import type { FinanceData } from '../../domain';

/** Add (no `account`) or edit one account in the Paid from list. */
export function AccountSheet({
  account,
  data,
  onSave,
  onRemove,
  onClose,
}: {
  account: Account | null;
  data: FinanceData;
  onSave: (account: Account) => Promise<boolean>;
  onRemove: (account: Account) => Promise<boolean>;
  onClose: () => void;
}) {
  const [nickname, setNickname] = useState(account?.nickname ?? '');
  const [type, setType] = useState<AccountType>(account?.type ?? 'checking');
  const [last4, setLast4] = useState(account?.last4 ?? '');
  const [problem, setProblem] = useState<string | null>(null);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [busy, setBusy] = useState(false);
  const last4Id = useId();
  const hintId = useId();

  async function run(action: () => Promise<boolean>) {
    setBusy(true);
    const ok = await action();
    setBusy(false);
    if (ok) onClose();
    else setProblem('Could not save that. Nothing was changed.');
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    const checked = checkAccountDraft({ nickname, type, last4 }, account ?? undefined);
    if (!checked.ok) {
      setProblem(checked.problem);
      return;
    }
    setProblem(null);
    void run(() => onSave({ ...checked.account, id: account?.id ?? newAccountId() }));
  }

  function askRemove() {
    if (!account) return;
    const use = accountUse(data, account.id);
    if (use.total > 0) {
      setProblem(`${account.nickname} is used by ${describeUse(use)}. Point those at another account first, then remove it.`);
      return;
    }
    setProblem(null);
    setConfirmRemove(true);
  }

  return (
    <Sheet title={account ? 'Edit account' : 'Add an account'} onClose={onClose}>
      <form onSubmit={submit} noValidate>
        <label className="field">
          <span className="field-label">Nickname</span>
          <input className="input" autoComplete="off" value={nickname} onChange={(event) => setNickname(event.target.value)} maxLength={40} />
        </label>
        <label className="field">
          <span className="field-label">Type</span>
          <select className="input" value={type} onChange={(event) => setType(event.target.value as AccountType)}>
            {ACCOUNT_TYPES.map((entry) => (
              <option key={entry.id} value={entry.id}>
                {entry.label}
              </option>
            ))}
          </select>
        </label>
        <div className="field">
          <label className="field-label" htmlFor={last4Id}>
            Last digits (optional)
          </label>
          <input
            id={last4Id}
            className="input"
            inputMode="numeric"
            autoComplete="off"
            value={last4}
            maxLength={4}
            onChange={(event) => setLast4(event.target.value.replace(/\D/g, '').slice(0, 4))}
            aria-describedby={hintId}
          />
          <span id={hintId} className="field-hint">
            Up to 4 digits so you can tell two accounts apart. Never the full account number.
          </span>
        </div>
        {problem ? <InlineNotice>{problem}</InlineNotice> : null}
        {confirmRemove && account ? (
          <div className="set-confirm">
            <p>Remove {account.nickname} from your list? Nothing uses it.</p>
            <div className="sheet-buttons">
              <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void run(() => onRemove(account))}>
                Yes, remove it
              </button>
              <button type="button" className="btn" onClick={() => setConfirmRemove(false)}>
                Keep it
              </button>
            </div>
          </div>
        ) : (
          <div className="sheet-buttons">
            <button type="submit" className="btn btn-primary" disabled={busy}>
              {account ? 'Save changes' : 'Add account'}
            </button>
            {account ? (
              <button type="button" className="btn" disabled={busy} onClick={askRemove}>
                Remove account
              </button>
            ) : null}
            <button type="button" className="btn btn-quiet" onClick={onClose}>
              Cancel
            </button>
          </div>
        )}
      </form>
    </Sheet>
  );
}

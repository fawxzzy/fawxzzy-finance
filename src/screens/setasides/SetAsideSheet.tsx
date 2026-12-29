import { useId, useState, type FormEvent } from 'react';
import type { FinanceData, SetAside } from '../../domain';
import { Link } from '../../shell/router';
import { InlineNotice } from '../../ui/Notice';
import { LookPicker } from '../../ui/LookPicker';
import { Sheet } from '../../ui/Sheet';
import { checkSetAsideDraft, draftOf, newSetAsideId } from './model';

/** Add (no `setAside`) or edit one set-aside; remove asks first. */
export function SetAsideSheet({
  setAside,
  data,
  onSave,
  onRemove,
  onClose,
}: {
  setAside: SetAside | null;
  data: FinanceData;
  onSave: (setAside: SetAside) => Promise<boolean>;
  onRemove: (setAside: SetAside) => Promise<boolean>;
  onClose: () => void;
}) {
  const [draft, setDraft] = useState(() => draftOf(setAside));
  const [problem, setProblem] = useState<string | null>(null);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [busy, setBusy] = useState(false);
  const amountHint = useId();
  const toHint = useId();
  const fromHint = useId();
  const enabledHint = useId();
  // Functional update, so an icon tap followed at once by a color tap keeps both.
  const set = (patch: Partial<typeof draft>) => setDraft((current) => ({ ...current, ...patch }));

  async function run(action: () => Promise<boolean>) {
    setBusy(true);
    const ok = await action();
    setBusy(false);
    if (ok) onClose();
    else setProblem('Could not save that. Nothing was changed.');
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    const checked = checkSetAsideDraft(draft, data, setAside ?? undefined);
    if (!checked.ok) {
      setProblem(checked.problem);
      return;
    }
    setProblem(null);
    void run(() => onSave({ ...checked.setAside, id: setAside?.id ?? newSetAsideId() }));
  }

  const noAccounts = data.accounts.length === 0;

  return (
    <Sheet title={setAside ? 'Edit set-aside' : 'Add a set-aside'} onClose={onClose}>
      <form onSubmit={submit} noValidate>
        <label className="field">
          <span className="field-label">Name</span>
          <input className="input" autoComplete="off" maxLength={40} placeholder="Food and gas" value={draft.name} onChange={(event) => set({ name: event.target.value })} />
        </label>
        <div className="field">
          <label className="field-label" htmlFor={`${amountHint}-amount`}>
            Amount each payday
          </label>
          <input
            id={`${amountHint}-amount`}
            className="input"
            inputMode="decimal"
            autoComplete="off"
            placeholder="0.00"
            value={draft.amount}
            onChange={(event) => set({ amount: event.target.value })}
            aria-describedby={amountHint}
          />
          <span id={amountHint} className="field-hint">
            Dollars, like 200 or 200.50. A transfer, not spending.
          </span>
        </div>
        <div className="field">
          <label className="field-label" htmlFor={`${toHint}-select`}>
            Moves to
          </label>
          <select
            id={`${toHint}-select`}
            className="input"
            value={draft.toAccountId}
            onChange={(event) => set({ toAccountId: event.target.value })}
            aria-describedby={noAccounts ? toHint : undefined}
          >
            <option value="">{noAccounts ? 'No accounts yet' : 'Pick an account'}</option>
            {data.accounts.map((account) => (
              <option key={account.id} value={account.id}>
                {account.nickname}
              </option>
            ))}
          </select>
          {noAccounts ? (
            <span id={toHint} className="field-hint">
              <Link to="/accounts" className="text-link">Add an account first</Link>, then come back.
            </span>
          ) : null}
        </div>
        <label className="field">
          <span className="field-label">From paycheck</span>
          <select className="input" value={draft.fromPaycheckId} onChange={(event) => set({ fromPaycheckId: event.target.value })}>
            <option value="">Your main paycheck</option>
            {data.paychecks.map((paycheck) => (
              <option key={paycheck.id} value={paycheck.id}>
                {paycheck.name}
              </option>
            ))}
          </select>
        </label>
        <div className="field">
          <label className="field-label" htmlFor={`${fromHint}-select`}>
            Taken from account
          </label>
          <select
            id={`${fromHint}-select`}
            className="input"
            value={draft.fromAccountId}
            onChange={(event) => set({ fromAccountId: event.target.value })}
            aria-describedby={fromHint}
          >
            <option value="">Where the paycheck lands</option>
            {data.accounts.map((account) => (
              <option key={account.id} value={account.id}>
                {account.nickname}
              </option>
            ))}
          </select>
          <span id={fromHint} className="field-hint">
            Only pick one if the money leaves a different account than the paycheck lands in.
          </span>
        </div>
        <LookPicker
          idPrefix="sa"
          value={draft}
          onChange={set}
          hint="Optional. Shows beside the set-aside on the Cycle, the Set-asides list and the paycheck split."
        />
        <div className="sa-check">
          <input
            id={`${enabledHint}-on`}
            type="checkbox"
            checked={draft.enabled}
            aria-describedby={enabledHint}
            onChange={(event) => set({ enabled: event.target.checked })}
          />
          <div>
            <label htmlFor={`${enabledHint}-on`} className="field-label">
              On
            </label>
            <span id={enabledHint} className="field-hint">
              Off keeps it saved but out of the math.
            </span>
          </div>
        </div>
        {problem ? <InlineNotice>{problem}</InlineNotice> : null}
        {confirmRemove && setAside ? (
          <div className="sa-confirm">
            <p>Remove {setAside.name}? Your cycle and balances stop counting it.</p>
            <div className="sheet-buttons">
              <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void run(() => onRemove(setAside))}>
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
              {setAside ? 'Save changes' : 'Add set-aside'}
            </button>
            {setAside ? (
              <button type="button" className="btn" disabled={busy} onClick={() => setConfirmRemove(true)}>
                Remove set-aside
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

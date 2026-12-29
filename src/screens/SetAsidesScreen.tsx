// Set-asides: a fixed amount moved out of each paycheck into one of your own accounts. Add, edit, turn off
// and list them here. What they do to the cycle is computed by src/domain (computeCycle), never here.
import { useEffect, useMemo, useState } from 'react';
import { computeCycle, cycleContaining, formatCents, lookOf, type SetAside } from '../domain';
import { useFinanceState, useFinanceStore } from '../shell/FinanceProvider';
import { Link } from '../shell/router';
import { BillBadge } from '../ui/BillIcon';
import { Notice } from '../ui/Notice';
import { appliesNowhere, routeWords } from './setasides/model';
import { SetAsideSheet } from './setasides/SetAsideSheet';
import { BootScreen } from '../ui/BootScreen';
import './setasides/setasides.css';

export function SetAsidesScreen() {
  const store = useFinanceStore();
  const { data, today, status, notice } = useFinanceState();
  const [open, setOpen] = useState<SetAside | 'new' | null>(null);
  useEffect(() => () => store.dismissNotice(), [store]);

  const result = useMemo(() => computeCycle(data, cycleContaining(data, today), today), [data, today]);

  if (status === 'loading') return <BootScreen variant="inline" text="Opening your bills…" />;

  async function save(next: SetAside): Promise<boolean> {
    const isNew = !data.setAsides.some((entry) => entry.id === next.id);
    const ok = await store.upsert('setAsides', next);
    if (ok) store.showNotice('info', isNew ? `${next.name} added.` : `${next.name} saved.`);
    return ok;
  }
  async function remove(gone: SetAside): Promise<boolean> {
    const ok = await store.remove('setAsides', gone.id);
    if (ok) store.showNotice('info', `${gone.name} removed.`);
    return ok;
  }

  return (
    <div className="setasides-screen">
      {notice ? <Notice notice={notice} onDismiss={store.dismissNotice} /> : null}

      <section className="group" aria-labelledby="sa-list-title">
        <h2 id="sa-list-title" className="group-title">
          Your set-asides
        </h2>
        <p className="group-note">
          A fixed amount moved out of each paycheck into one of your accounts. It lowers what is left in the cycle but is never a bill or a loss.
        </p>
        {data.setAsides.length === 0 ? (
          <p className="group-empty">No set-asides yet. Add one, like $200 each payday for groceries.</p>
        ) : (
          <ul className="rows">
            {data.setAsides.map((setAside) => (
              <li key={setAside.id} className="row-item">
                <button
                  type="button"
                  className={`row${setAside.enabled ? '' : ' tone-muted'}`}
                  onClick={() => setOpen(setAside)}
                  aria-label={`Edit ${setAside.name}`}
                >
                  <span className="row-main">
                    <span className="row-name">
                      <BillBadge bill={lookOf(setAside)} fallback="rgb(var(--fx-accent))" size={16} />
                      {setAside.name}
                      {setAside.enabled ? null : <span className="tag">Off</span>}
                      {appliesNowhere(data, setAside) ? <span className="tag tag-amber">No paycheck</span> : null}
                    </span>
                    <span className="row-sub">{routeWords(data, setAside)}</span>
                  </span>
                  <span className="row-amount">
                    <span className="amount">{formatCents(setAside.amountCents)}</span>
                    <span className="caption">each payday</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
        <button type="button" className="btn sa-add" onClick={() => setOpen('new')}>
          Add a set-aside
        </button>
      </section>

      <section className="group" aria-labelledby="sa-total-title">
        <h2 id="sa-total-title" className="group-title">
          This cycle
        </h2>
        <p className="sa-total" data-testid="setaside-total">
          <span className="left-over-label">Set aside</span>
          <span className="sa-total-value">{formatCents(result.setAsideCents)}</span>
        </p>
        <p className="group-note">
          The total the Cycle screen subtracts from what is left.{' '}
          <Link to="/accounts" className="text-link">See where each paycheck lands</Link>.
        </p>
      </section>

      {open !== null ? (
        <SetAsideSheet setAside={open === 'new' ? null : open} data={data} onSave={save} onRemove={remove} onClose={() => setOpen(null)} />
      ) : null}
    </div>
  );
}

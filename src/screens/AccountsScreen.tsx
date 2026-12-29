// Accounts: each account's balance and where it should stand after this cycle, how each paycheck is
// split on payday, and the estimated payoff date of loans and cards. Every number comes from src/domain.
import { useEffect, useMemo, useState } from 'react';
import { cycleContaining, formatCents, formatWithWeekday, lookOf, type Account, type Paycheck } from '../domain';
import { useFinanceState, useFinanceStore } from '../shell/FinanceProvider';
import { Link } from '../shell/router';
import { BillBadge } from '../ui/BillIcon';
import { Notice } from '../ui/Notice';
import { BalanceSheet } from './accounts/BalanceSheet';
import { SplitSheet } from './accounts/SplitSheet';
import {
  accountRows,
  aprWords,
  balanceWords,
  canSplit,
  cycleLastDay,
  describePayoff,
  formatDay,
  isShort,
  payoffRows,
  splitRows,
} from './accounts/model';
import { AccountSheet } from './settings/AccountSheet';
import { accountTypeLabel } from './settings/accounts';
import { BootScreen } from '../ui/BootScreen';
import './accounts/accounts.css';

type Open = { kind: 'balance'; account: Account } | { kind: 'account'; account: Account | null } | { kind: 'split'; paycheck: Paycheck } | null;

export function AccountsScreen() {
  const store = useFinanceStore();
  const { data, today, status, notice } = useFinanceState();
  const [open, setOpen] = useState<Open>(null);
  useEffect(() => () => store.dismissNotice(), [store]);

  const cycle = useMemo(() => cycleContaining(data, today), [data, today]);
  const rows = useMemo(() => accountRows(data, cycle, today), [data, cycle, today]);
  const splits = useMemo(() => splitRows(data, cycle, today), [data, cycle, today]);
  const payoffs = useMemo(() => payoffRows(data, today), [data, today]);

  if (status === 'loading') return <BootScreen variant="inline" text="Opening your bills…" />;

  async function saveBalance(next: Account): Promise<boolean> {
    const ok = await store.upsert('accounts', next);
    if (ok) {
      const cleared = next.balanceCents === undefined;
      store.showNotice('info', cleared ? `${next.nickname} balance cleared.` : `${next.nickname} balance saved.`);
    }
    return ok;
  }
  async function saveAccount(next: Account): Promise<boolean> {
    const isNew = !data.accounts.some((entry) => entry.id === next.id);
    const ok = await store.upsert('accounts', next);
    if (ok) store.showNotice('info', isNew ? `${next.nickname} added.` : `${next.nickname} saved.`);
    return ok;
  }
  async function removeAccount(gone: Account): Promise<boolean> {
    const ok = await store.remove('accounts', gone.id);
    if (ok) store.showNotice('info', `${gone.nickname} removed.`);
    return ok;
  }
  async function saveSplit(next: Paycheck): Promise<boolean> {
    const ok = await store.upsert('paychecks', next);
    if (ok) store.showNotice('info', `${next.name} split saved.`);
    return ok;
  }

  return (
    <div className="accounts-screen">
      {notice ? <Notice notice={notice} onDismiss={store.dismissNotice} /> : null}

      <section className="group" aria-labelledby="acc-balances-title">
        <h2 id="acc-balances-title" className="group-title">
          Balances
        </h2>
        <p className="acc-through">
          Where each account should stand after {cycle.isMonthFallback ? 'this month' : 'this cycle'}, through {formatDay(cycleLastDay(cycle), today)}.
        </p>
        {rows.length === 0 ? (
          <p className="group-empty">No accounts yet. Add the ones your money moves through.</p>
        ) : (
          <ul className="rows">
            {rows.map((row) => (
              <li key={row.account.id} className="row-item">
                <button
                  type="button"
                  className={`row acc-row${isShort(row) ? ' tone-amber' : ''}`}
                  onClick={() => setOpen({ kind: 'balance', account: row.account })}
                  aria-label={`${row.account.nickname}, ${balanceWords(row, today)}. Change balance`}
                >
                  <span className="row-main">
                    <span className="row-name">
                      {row.account.nickname}
                      {row.old ? <span className="tag tag-amber">Old balance</span> : null}
                      {isShort(row) ? <span className="tag tag-amber">Short</span> : null}
                    </span>
                    <span className="row-sub">
                      {accountTypeLabel(row.account.type)}
                      {row.account.last4 ? ` · ends ${row.account.last4}` : ''}
                    </span>
                    <span className="row-sub">{balanceWords(row, today)}</span>
                  </span>
                  {row.projection ? (
                    <span className="acc-figures">
                      <span className="amount">{formatCents(row.projection.projectedCents)}</span>
                      <span className="acc-figure-label">{row.debt ? 'owed after this cycle' : 'after this cycle'}</span>
                    </span>
                  ) : (
                    <span className="acc-figures">
                      <span className="acc-figure-label">Add a balance</span>
                    </span>
                  )}
                </button>
              </li>
            ))}
          </ul>
        )}
        <button type="button" className="btn acc-add" onClick={() => setOpen({ kind: 'account', account: null })}>
          Add an account
        </button>
        <p className="group-note">A projection is a plan from the balance you typed, not what your bank shows.</p>
      </section>

      <section className="group" aria-labelledby="acc-split-title">
        <h2 id="acc-split-title" className="group-title">
          Paycheck split
        </h2>
        <p className="group-note">How each paycheck is divided on payday. With no split, the whole paycheck lands in its deposit account.</p>
        {splits.length === 0 ? (
          <p className="group-empty">
            No paychecks yet. <Link to="/bills/new" className="text-link">Add one on the Bills tab</Link>.
          </p>
        ) : (
          splits.map((row) => (
            <div key={row.paycheck.id} className="acc-card">
              <p className="row-name">
                <BillBadge bill={lookOf(row.paycheck)} fallback="rgb(var(--fx-accent))" size={16} />
                {row.paycheck.name}
              </p>
              <p className="row-sub">
                {row.occurrence
                  ? `${formatWithWeekday(row.occurrence.date)} · ${formatCents(row.occurrence.amountCents)}${row.isSplit ? '' : ' · no split set'}`
                  : canSplit(row.paycheck)
                    ? 'No payday in this cycle'
                    : 'Irregular: you add each payment when it lands'}
              </p>
              {row.parts.length > 0 ? (
                <ul className="acc-parts">
                  {row.parts.map((part, index) => (
                    <li key={`${part.kind}-${part.label}-${index}`} className="acc-part">
                      <span className="acc-part-name">
                        {part.look ? <BillBadge bill={part.look} fallback="rgb(var(--fx-accent))" size={16} /> : null}
                        {part.label}
                        {part.accountName ? ` to ${part.accountName}` : ''}
                      </span>
                      <span className="acc-part-amount">{formatCents(part.amountCents)}</span>
                    </li>
                  ))}
                </ul>
              ) : null}
              {canSplit(row.paycheck) ? (
                <div className="acc-card-actions">
                  <button type="button" className="btn" onClick={() => setOpen({ kind: 'split', paycheck: row.paycheck })} aria-label={`Edit ${row.paycheck.name} split`}>
                    Edit split
                  </button>
                  <Link to="/setasides" className="btn btn-quiet">
                    Set-asides
                  </Link>
                </div>
              ) : null}
            </div>
          ))
        )}
      </section>

      <section className="group" aria-labelledby="acc-payoff-title">
        <h2 id="acc-payoff-title" className="group-title">
          Payoff
        </h2>
        <p className="group-note">What is left on a loan or card and when it ends at the rate you set on its bill.</p>
        {payoffs.length === 0 ? (
          <p className="group-empty">
            No bill pays down an account yet. On a bill, choose the account it pays.
          </p>
        ) : (
          payoffs.map((row) => (
            <div key={row.bill.id} className="acc-card">
              <p className="row-name">{row.account.nickname}</p>
              <p className="row-sub">
                Paid by {row.bill.name} · {formatCents(row.bill.amountCents)} · {aprWords(row.bill)}
              </p>
              <p className="row-sub">{row.leftCents === undefined ? 'No balance typed in yet' : `${formatCents(row.leftCents)} left`}</p>
              <p>{describePayoff(row)}</p>
              <div className="acc-card-actions">
                <Link to={`/bills/${encodeURIComponent(row.bill.id)}`} className="btn btn-quiet">
                  Edit {row.bill.name}
                </Link>
              </div>
            </div>
          ))
        )}
      </section>

      {open?.kind === 'balance' ? (
        <BalanceSheet
          account={open.account}
          today={today}
          onSave={saveBalance}
          onEditDetails={() => setOpen({ kind: 'account', account: open.account })}
          onClose={() => setOpen(null)}
        />
      ) : null}
      {open?.kind === 'account' ? (
        <AccountSheet account={open.account} data={data} onSave={saveAccount} onRemove={removeAccount} onClose={() => setOpen(null)} />
      ) : null}
      {open?.kind === 'split' ? <SplitSheet paycheck={open.paycheck} data={data} onSave={saveSplit} onClose={() => setOpen(null)} /> : null}
    </div>
  );
}

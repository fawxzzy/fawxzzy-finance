// Summary: totals for a chosen period (day, week, cycle, month, year): money in, bills out, paid so far,
// still due and left over, split by category or by what pays it. Every number comes from `summarize`.
import { useEffect, useMemo, useState } from 'react';
import { formatCents, NO_ACCOUNT, summarize, type IsoDate, type Period } from '../domain';
import { useFinanceState, useFinanceStore } from '../shell/FinanceProvider';
import { ChevronLeftIcon, ChevronRightIcon } from '../ui/icons';
import { Notice } from '../ui/Notice';
import { PERIODS, periodNoun, periodTitle, relationToToday, shiftPeriod, splitRows } from './summary/period';
import { BootScreen } from '../ui/BootScreen';
import './summary/summary.css';

type SplitBy = 'category' | 'account';

function Row({ label, value, caption, strong = false }: { label: string; value: string; caption?: string; strong?: boolean }) {
  return (
    <div className={strong ? 'sum-row is-strong' : 'sum-row'}>
      <dt>
        {label}
        {caption ? <span className="sum-caption">{caption}</span> : null}
      </dt>
      <dd>{value}</dd>
    </div>
  );
}

export function SummaryScreen() {
  const store = useFinanceStore();
  const { data, today, status, notice } = useFinanceState();
  const [period, setPeriod] = useState<Period>('cycle');
  const [anchor, setAnchor] = useState<IsoDate | null>(null);
  const [splitBy, setSplitBy] = useState<SplitBy>('category');
  useEffect(() => () => store.dismissNotice(), [store]);

  const date = anchor ?? today;
  const summary = useMemo(() => summarize(data, period, date, today), [data, period, date, today]);
  const relation = relationToToday(summary, today);

  const accountName = (key: string): string => {
    if (key === NO_ACCOUNT) return 'No account set';
    return data.accounts.find((account) => account.id === key)?.nickname ?? 'Removed account';
  };
  const rows = splitRows(splitBy === 'category' ? summary.byCategory : summary.byAccount, splitBy === 'category' ? (key) => key : accountName);

  if (status === 'loading') return <BootScreen variant="inline" text="Opening your bills…" />;

  const noun = periodNoun(period);
  const empty = summary.moneyInCents === 0 && summary.billsOutCents === 0;
  const timingText = relation === 'current' ? `This ${noun}` : relation === 'past' ? `An earlier ${noun}` : `A later ${noun}`;

  return (
    <div className="summary-screen">
      <div className="sum-periods" role="group" aria-label="Period">
        {PERIODS.map((entry) => (
          <button
            key={entry.id}
            type="button"
            className={`btn sum-period${entry.id === period ? ' is-on' : ''}`}
            aria-pressed={entry.id === period}
            onClick={() => setPeriod(entry.id)}
          >
            {entry.label}
          </button>
        ))}
      </div>

      <section className="sum-nav" aria-label={`Choose the ${noun}`}>
        <button type="button" className="btn btn-icon" aria-label={`Previous ${noun}`} onClick={() => setAnchor(shiftPeriod(data, period, date, -1))}>
          <ChevronLeftIcon />
        </button>
        <div className="sum-nav-title" aria-live="polite">
          <span className="sum-range">{periodTitle(summary)}</span>
          <span className="sum-timing">{timingText}</span>
        </div>
        <button type="button" className="btn btn-icon" aria-label={`Next ${noun}`} onClick={() => setAnchor(shiftPeriod(data, period, date, 1))}>
          <ChevronRightIcon />
        </button>
      </section>
      {relation !== 'current' ? (
        <button type="button" className="btn btn-quiet sum-today" onClick={() => setAnchor(null)}>
          Back to this {noun}
        </button>
      ) : null}
      {notice ? <Notice notice={notice} onDismiss={store.dismissNotice} /> : null}

      {empty ? (
        <p className="group-empty sum-empty">Nothing is due or coming in during this {noun}.</p>
      ) : null}

      <section className="group" aria-labelledby="sum-totals-title">
        <h2 id="sum-totals-title" className="group-title">
          Totals
        </h2>
        <dl className="sum-list">
          <Row label="Money in" caption="expected" value={formatCents(summary.moneyInCents)} />
          {summary.receivedSoFarCents !== 0 ? <Row label="Received so far" caption="confirmed" value={formatCents(summary.receivedSoFarCents)} /> : null}
          <Row label="Bills out" caption="paid plus still due" value={formatCents(summary.billsOutCents)} />
          <Row label="Paid so far" caption="includes auto-marked" value={formatCents(summary.paidSoFarCents)} />
          <Row label="Still due" caption="not paid yet" value={formatCents(summary.stillDueCents)} />
        </dl>
        <p className={`sum-left${summary.leftOverCents < 0 ? ' is-short' : ''}`}>
          <span className="sum-left-label">Left over</span>
          <span className="sum-left-value">{formatCents(summary.leftOverCents)}</span>
          {summary.leftOverCents < 0 ? <span className="tag tag-amber">Short</span> : null}
        </p>
        <p className="group-note">A plan, not the cash in your account.</p>
      </section>

      <section className="group" aria-labelledby="sum-split-title">
        <h2 id="sum-split-title" className="group-title">
          Bills out, split
        </h2>
        <div className="sum-split-toggle" role="group" aria-label="Split bills by">
          <button type="button" className={`btn sum-period${splitBy === 'category' ? ' is-on' : ''}`} aria-pressed={splitBy === 'category'} onClick={() => setSplitBy('category')}>
            By category
          </button>
          <button type="button" className={`btn sum-period${splitBy === 'account' ? ' is-on' : ''}`} aria-pressed={splitBy === 'account'} onClick={() => setSplitBy('account')}>
            By paid from
          </button>
        </div>
        {rows.length === 0 ? (
          <p className="group-empty">No bills to split in this {noun}.</p>
        ) : (
          <ul className="sum-splits">
            {rows.map((row) => (
              <li key={row.key} className="sum-split">
                <span className="sum-split-name">{row.label}</span>
                <span className="sum-split-amount">{formatCents(row.cents)}</span>
                <span className="sum-bar" aria-hidden="true">
                  <span className="sum-bar-fill" style={{ width: `${row.share}%` }} />
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

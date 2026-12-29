// Cycle (home): the current pay cycle, read top to bottom. Paycheck at the top, then each bill due in
// the cycle in date order, then what is left at the bottom. All numbers come from the domain.
import { useId, type ReactNode } from 'react';
import { formatCents, type CycleLine } from '../domain';
import { Link } from '../shell/router';
import { useCycleView, useFinanceState, useFinanceStore } from '../shell/FinanceProvider';
import { CycleNav } from './cycle/CycleNav';
import { LineRow } from './cycle/LineRow';
import { lineLook } from './cycle/lineLook';
import { useMarkFlow } from './cycle/useMarkFlow';
import { Notice } from '../ui/Notice';
import { BootScreen } from '../ui/BootScreen';
import './cycle/spend-link.css';

function Group({ title, note, lines, empty, action, children }: { title: string; note?: string; lines: CycleLine[]; empty?: string; action?: ReactNode; children: (line: CycleLine) => ReactNode }) {
  const id = useId();
  if (lines.length === 0 && !empty) return null;
  return (
    <section className="group" aria-labelledby={id}>
      <h2 id={id} className="group-title">
        {title}
      </h2>
      {note ? <p className="group-note">{note}</p> : null}
      {lines.length === 0 ? (
        <p className="group-empty">{empty}</p>
      ) : (
        <ul className="rows">{lines.map((line) => children(line))}</ul>
      )}
      {action}
    </section>
  );
}

function Totals() {
  const { result } = useCycleView();
  const r = result;
  const line = (label: string, value: string, strong = false) => (
    <div className={strong ? 'totals-row is-strong' : 'totals-row'}>
      <dt>{label}</dt>
      <dd>{value}</dd>
    </div>
  );
  return (
    <section className="group totals" aria-labelledby="left-over-title">
      <h2 id="left-over-title" className="group-title">
        Left over
      </h2>
      <dl className="totals-list">
        {line('Money in, confirmed', formatCents(r.moneyInConfirmedCents))}
        {line('Money in, expected', formatCents(r.moneyInExpectedCents))}
        {line('Bills, paid', formatCents(r.billsConfirmedCents))}
        {line('Bills, expected', formatCents(r.billsExpectedCents))}
        {r.overdueCents !== 0 ? line('Overdue, still owed', formatCents(r.overdueCents)) : null}
        {r.setAsideCents !== 0 ? line('Set aside', formatCents(r.setAsideCents)) : null}
        {r.reserveCents !== 0 ? line('Saving for it', formatCents(r.reserveCents)) : null}
        {r.allowance.enabled ? line(`Daily allowance (${r.allowance.days} days)`, formatCents(r.allowanceCents)) : null}
      </dl>
      <p className={`left-over${r.leftOverCents < 0 ? ' is-short' : ''}`}>
        <span className="left-over-label">Left over (planned)</span>
        <span className="left-over-value">{formatCents(r.leftOverCents)}</span>
        {r.leftOverCents < 0 ? <span className="tag tag-amber">Short</span> : null}
      </p>
      <p className="group-note">A plan, not the cash in your account.</p>
      {r.allowance.enabled ? (
        <p className="group-note">
          Logged spending {formatCents(r.allowance.loggedCents)}:{' '}
          {r.allowance.underCents >= 0
            ? `${formatCents(r.allowance.underCents)} under the allowance`
            : `${formatCents(Math.abs(r.allowance.underCents))} over the allowance`}
          .
        </p>
      ) : r.leftAfterLoggedCents !== undefined && r.loggedSpendingCents > 0 ? (
        <p className="group-note">Left after logged spending: {formatCents(r.leftAfterLoggedCents)}</p>
      ) : null}
    </section>
  );
}

export function CycleScreen() {
  const store = useFinanceStore();
  const { data, today, status, notice } = useFinanceState();
  const { cycle, result, billsDue } = useCycleView();
  const mark = useMarkFlow();

  const isEmpty = data.bills.length === 0 && data.paychecks.length === 0;

  const renderRow = (line: CycleLine) => (
    <LineRow key={line.key} line={line} record={mark.recordOf(line)} onOpen={mark.onOpen} onSwipe={mark.onSwipe} look={lineLook(data, line)} />
  );

  if (status === 'loading') return <BootScreen variant="inline" text="Opening your bills…" />;

  return (
    <div className="cycle-screen">
      <CycleNav cycle={cycle} today={today} billsDue={billsDue} onStep={store.stepCycle} onToday={store.goToToday} />
      {notice ? <Notice notice={notice} onDismiss={store.dismissNotice} /> : null}
      {isEmpty ? (
        <div className="first-run">
          <h2 className="group-title">Nothing here yet</h2>
          <p>Add your paycheck and your bills, and this screen shows what is due and what is left.</p>
          <Link to="/bills" className="btn btn-primary">
            Go to Bills
          </Link>
        </div>
      ) : null}
      {isEmpty ? null : (
        <>
        <Group title="Paycheck" lines={result.paychecks} empty="No paycheck in this cycle.">
          {renderRow}
        </Group>
        <Group title="Overdue" note="From earlier cycles, not marked paid. Counted as still owed." lines={result.overdue}>
          {renderRow}
        </Group>
        <Group title="Bills due" note="Swipe a bill left or tap it to mark it paid." lines={result.due} empty="No bills due in this cycle.">
          {renderRow}
        </Group>
        <Group title="Set aside" lines={[...result.setAsides, ...result.reserves]}>
          {renderRow}
        </Group>
        <Group
          title="Everyday spending"
          lines={result.spending}
          empty="Nothing logged this cycle."
          action={
            <Link to="/spending" className="btn cycle-spend-link">
              Log spending or set an allowance
            </Link>
          }
        >
          {renderRow}
        </Group>
        <Group title="Cleared" note="Paid bills, with the amount actually paid." lines={result.cleared}>
          {renderRow}
        </Group>
        <Totals />
        </>
      )}
      {mark.sheet}
    </div>
  );
}

// Cycle (home): the current pay cycle, read top to bottom. Paycheck at the top, then each bill due in
// the cycle in date order, then what is left at the bottom. All numbers come from the domain.
import { useId, useState, type ReactNode } from 'react';
import { formatCents, formatShort, type CycleLine } from '../domain';
import { Link } from '../shell/router';
import { useCycleView, useFinanceState, useFinanceStore } from '../shell/FinanceProvider';
import { CycleNav } from './cycle/CycleNav';
import { LineRow } from './cycle/LineRow';
import { MarkSheet } from './cycle/MarkSheet';
import { describeLine } from './cycle/describe';
import { Notice } from '../ui/Notice';
import type { DoneInput } from '../shell/store';

function Group({ title, note, lines, empty, children }: { title: string; note?: string; lines: CycleLine[]; empty?: string; children: (line: CycleLine) => ReactNode }) {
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
  const [open, setOpen] = useState<CycleLine | null>(null);
  const recordOf = (line: CycleLine) => data.records.find((record) => record.id === line.key);

  const isEmpty = data.bills.length === 0 && data.paychecks.length === 0;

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

  // Swiping fills in the template amount and date; tapping the row lets the person change them first.
  const swipe = (line: CycleLine) => markAndAnnounce(line, { amountCents: line.amountCents, date: line.date ?? today });

  const renderRow = (line: CycleLine) => (
    <LineRow key={line.key} line={line} record={recordOf(line)} onOpen={setOpen} onSwipe={(l) => void swipe(l)} />
  );

  if (status === 'loading') return <p className="group-empty">Opening your bills…</p>;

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
        <Group title="Everyday spending" lines={result.spending}>
          {renderRow}
        </Group>
        <Group title="Cleared" note="Paid bills, with the amount actually paid." lines={result.cleared}>
          {renderRow}
        </Group>
        <Totals />
        </>
      )}
      {open ? (
        <MarkSheet
          key={open.key}
          line={open}
          record={recordOf(open)}
          actions={{ done: (_key, input) => markAndAnnounce(open, input), skip: store.skip, unmark: store.unmark }}
          onClose={() => setOpen(null)}
        />
      ) : null}
    </div>
  );
}

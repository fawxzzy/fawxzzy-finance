// Everyday spending: the optional daily allowance and a quick log for what is not a bill (groceries, gas,
// eating out). Every sum comes from the domain (`spendingView`); logged spending is never counted as a bill.
// Reached from the Everyday spending group on the Cycle screen (path /spending, under the Cycle tab).
import { useEffect, useId, useState, type FormEvent } from 'react';
import { formatCents, formatShort, type IsoDate, type SpendLog } from '../domain';
import { Link } from '../shell/router';
import { useFinanceState, useFinanceStore } from '../shell/FinanceProvider';
import { centsToInput } from '../shell/money-input';
import { InlineNotice, Notice } from '../ui/Notice';
import { categoryList } from './settings/categories';
import { MAX_SPEND_CATEGORY, MAX_SPEND_NOTE, blankSpendForm, checkSpendForm, parseAllowance, spendingView, type SpendForm } from './spending/model';
import { newId } from './EditScreen';
import { BootScreen } from '../ui/BootScreen';
import './spending/spending.css';

function Summary({ view }: { view: ReturnType<typeof spendingView> }) {
  const { today, allowance } = view;
  return (
    <>
      <section className="group" aria-labelledby="sp-today-title">
        <h2 id="sp-today-title" className="group-title">
          Today
        </h2>
        <dl className="totals-list">
          {today.enabled ? (
            <div className="totals-row">
              <dt>Daily allowance</dt>
              <dd>{formatCents(today.perDayCents)}</dd>
            </div>
          ) : null}
          <div className="totals-row">
            <dt>Logged today</dt>
            <dd>{formatCents(today.spentCents)}</dd>
          </div>
        </dl>
        {today.enabled ? (
          <p className={`sp-left${today.leftCents < 0 ? ' is-over' : ''}`} data-testid="sp-today-left">
            <span className="sp-left-label">{today.leftCents < 0 ? 'Over today' : 'Left today'}</span>
            <span className="sp-left-value">{formatCents(Math.abs(today.leftCents))}</span>
            {today.leftCents < 0 ? <span className="tag tag-amber">Over</span> : null}
          </p>
        ) : (
          <p className="group-note">Turn on a daily allowance below to see what is left each day.</p>
        )}
      </section>

      <section className="group" aria-labelledby="sp-cycle-title">
        <h2 id="sp-cycle-title" className="group-title">
          This cycle
        </h2>
        <p className="group-note">{view.cycle.label}</p>
        <dl className="totals-list">
          {allowance.enabled ? (
            <div className="totals-row">
              <dt>{`Allowance (${allowance.days} days)`}</dt>
              <dd>{formatCents(allowance.totalCents)}</dd>
            </div>
          ) : null}
          <div className="totals-row">
            <dt>Logged spending</dt>
            <dd>{formatCents(allowance.loggedCents)}</dd>
          </div>
        </dl>
        {allowance.enabled ? (
          <p className="group-note" data-testid="sp-cycle-status">
            {allowance.underCents >= 0
              ? `${formatCents(allowance.underCents)} under the allowance.`
              : `${formatCents(Math.abs(allowance.underCents))} over the allowance.`}
          </p>
        ) : null}
        <p className="group-note">Logged spending is never counted as a bill.</p>
        {view.byCategory.length > 1 || (view.byCategory[0] && view.byCategory[0].category !== 'Uncategorized') ? (
          <ul className="sp-cats" aria-label="Logged spending by category">
            {view.byCategory.map((entry) => (
              <li key={entry.category}>
                <span>{entry.category}</span>
                <span className="amount">{formatCents(entry.cents)}</span>
              </li>
            ))}
          </ul>
        ) : null}
      </section>
    </>
  );
}

function QuickLog({ today, cycleStart, categories, onLog }: { today: string; cycleStart: IsoDate; categories: string[]; onLog: (entry: Omit<SpendLog, 'id'>) => Promise<boolean> }) {
  const [form, setForm] = useState<SpendForm>(() => blankSpendForm(today));
  const [problems, setProblems] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const id = useId();
  const set = (patch: Partial<SpendForm>) => setForm((current) => ({ ...current, ...patch }));

  async function submit(event: FormEvent) {
    event.preventDefault();
    const checked = checkSpendForm(form, today, cycleStart);
    if (!checked.ok) {
      setProblems(checked.problems);
      return;
    }
    setProblems([]);
    setSaving(true);
    const ok = await onLog(checked.entry);
    setSaving(false);
    if (ok) setForm(blankSpendForm(today));
  }

  return (
    <section className="group" aria-labelledby="sp-log-title">
      <h2 id="sp-log-title" className="group-title">
        Quick log
      </h2>
      <p className="group-note">One total for a day or a week, or a few amounts with a category. No receipts needed.</p>
      <form onSubmit={(event) => void submit(event)} noValidate>
        <div className="field">
          <label className="field-label" htmlFor={`${id}-amount`}>
            Amount
          </label>
          <input
            id={`${id}-amount`}
            className="input"
            inputMode="decimal"
            autoComplete="off"
            placeholder="0.00"
            value={form.amount}
            onChange={(event) => set({ amount: event.target.value })}
            aria-describedby={`${id}-amount-h`}
          />
          <span id={`${id}-amount-h`} className="field-hint">
            Dollars, like 12 or 12.50.
          </span>
        </div>
        <div className="field">
          <label className="field-label" htmlFor={`${id}-date`}>
            Day
          </label>
          <input
            id={`${id}-date`}
            className="input"
            type="date"
            min={cycleStart}
            max={today}
            value={form.date}
            onChange={(event) => set({ date: event.target.value })}
            aria-describedby={`${id}-date-h`}
          />
          <span id={`${id}-date-h`} className="field-hint">
            Log a week at once by picking its last day.
          </span>
        </div>
        <div className="field">
          <label className="field-label" htmlFor={`${id}-cat`}>
            Category
          </label>
          <input
            id={`${id}-cat`}
            className="input"
            autoComplete="off"
            maxLength={MAX_SPEND_CATEGORY}
            value={form.category}
            onChange={(event) => set({ category: event.target.value })}
            aria-describedby={`${id}-cat-h`}
          />
          <span id={`${id}-cat-h`} className="field-hint">
            Optional. Pick one below or type your own.
          </span>
          <div className="sp-chips" role="group" aria-label="Categories">
            {categories.map((name) => (
              <button key={name} type="button" className="btn sp-chip" aria-pressed={form.category === name} onClick={() => set({ category: form.category === name ? '' : name })}>
                {name}
              </button>
            ))}
          </div>
        </div>
        <div className="field">
          <label className="field-label" htmlFor={`${id}-note`}>
            Note
          </label>
          <input
            id={`${id}-note`}
            className="input"
            autoComplete="off"
            maxLength={MAX_SPEND_NOTE}
            value={form.note}
            onChange={(event) => set({ note: event.target.value })}
            aria-describedby={`${id}-note-h`}
          />
          <span id={`${id}-note-h`} className="field-hint">
            Optional, like "groceries".
          </span>
        </div>
        {problems.map((text) => (
          <InlineNotice key={text}>{text}</InlineNotice>
        ))}
        <button type="submit" className="btn btn-primary" disabled={saving}>
          Log spending
        </button>
      </form>
    </section>
  );
}

function AllowanceSettings() {
  const store = useFinanceStore();
  const { data } = useFinanceState();
  const { allowanceEnabled, allowanceCents } = data.settings;
  const [on, setOn] = useState(allowanceEnabled);
  const [amount, setAmount] = useState(allowanceCents > 0 ? centsToInput(allowanceCents) : '');
  const [problem, setProblem] = useState<string | null>(null);
  const id = useId();

  async function save(event: FormEvent) {
    event.preventDefault();
    if (!on) {
      setProblem(null);
      if (await store.saveSettings({ ...data.settings, allowanceEnabled: false })) store.showNotice('info', 'Daily allowance is off.');
      return;
    }
    const cents = parseAllowance(amount);
    if (cents === null) {
      setProblem('Enter the amount per day like 30 or 30.50.');
      return;
    }
    setProblem(null);
    if (await store.saveSettings({ ...data.settings, allowanceEnabled: true, allowanceCents: cents })) {
      store.showNotice('info', `Daily allowance is ${formatCents(cents)} a day.`);
    }
  }

  return (
    <section className="group" aria-labelledby="sp-allow-title">
      <h2 id="sp-allow-title" className="group-title">
        Daily allowance
      </h2>
      <p className="group-note">What you expect to spend each day. The cycle takes it out of left over for every day in the cycle.</p>
      <form onSubmit={(event) => void save(event)} noValidate>
        <div className="sp-toggle">
          <input id={`${id}-on`} type="checkbox" checked={on} onChange={(event) => setOn(event.target.checked)} aria-describedby={`${id}-on-h`} />
          <span className="sp-toggle-text">
            <label htmlFor={`${id}-on`} className="sp-toggle-label">
              Use a daily allowance
            </label>
            <span id={`${id}-on-h`} className="field-hint">
              Off means left over ignores everyday spending.
            </span>
          </span>
        </div>
        {on ? (
          <div className="field">
            <label className="field-label" htmlFor={`${id}-amount`}>
              Per day
            </label>
            <input
              id={`${id}-amount`}
              className="input"
              inputMode="decimal"
              autoComplete="off"
              placeholder="0.00"
              value={amount}
              onChange={(event) => setAmount(event.target.value)}
              aria-describedby={`${id}-amount-h`}
            />
            <span id={`${id}-amount-h`} className="field-hint">
              Dollars, like 30 or 30.50.
            </span>
          </div>
        ) : null}
        {problem ? <InlineNotice>{problem}</InlineNotice> : null}
        <button type="submit" className="btn">
          Save allowance
        </button>
      </form>
    </section>
  );
}

function Entries({ entries, onDelete }: { entries: SpendLog[]; onDelete: (entry: SpendLog) => void }) {
  return (
    <section className="group" aria-labelledby="sp-list-title">
      <h2 id="sp-list-title" className="group-title">
        Logged this cycle
      </h2>
      {entries.length === 0 ? (
        <p className="group-empty">Nothing logged yet this cycle.</p>
      ) : (
        <ul className="rows">
          {entries.map((entry) => {
            const label = entry.note ?? entry.category ?? 'Everyday spending';
            return (
              <li key={entry.id} className="row-item sp-entry">
                <span className="row-static">
                  <span className="row-main">
                    <span className="row-name">{label}</span>
                    <span className="row-sub">{[formatShort(entry.date), entry.note && entry.category ? entry.category : ''].filter(Boolean).join(' · ')}</span>
                  </span>
                  <span className="row-amount">
                    <span className="amount">{formatCents(entry.amountCents)}</span>
                  </span>
                </span>
                <button type="button" className="btn btn-quiet sp-delete" onClick={() => onDelete(entry)} aria-label={`Delete ${label}, ${formatCents(entry.amountCents)}, ${formatShort(entry.date)}`}>
                  Delete
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

export function SpendingScreen() {
  const store = useFinanceStore();
  const { data, today, status, notice } = useFinanceState();
  useEffect(() => () => store.dismissNotice(), [store]);

  if (status === 'loading') return <BootScreen variant="inline" text="Opening your bills…" />;

  const view = spendingView(data, today);

  async function log(entry: Omit<SpendLog, 'id'>): Promise<boolean> {
    const ok = await store.upsert('spendLog', { ...entry, id: newId('spend') });
    if (ok) store.showNotice('info', `Logged ${formatCents(entry.amountCents)} for ${formatShort(entry.date)}.`);
    return ok;
  }

  async function remove(entry: SpendLog) {
    if (!(await store.remove('spendLog', entry.id))) return;
    store.showNotice('info', `Deleted ${formatCents(entry.amountCents)} from ${formatShort(entry.date)}.`, {
      label: 'Undo',
      run: () => {
        void store.upsert('spendLog', entry).then((ok) => {
          if (ok) store.showNotice('info', 'Put it back.');
        });
      },
    });
  }

  return (
    <div className="spending-screen">
      <p className="sp-back">
        <Link to="/" className="btn btn-quiet">
          Back to the cycle
        </Link>
      </p>
      {notice ? <Notice notice={notice} onDismiss={store.dismissNotice} /> : null}
      <Summary view={view} />
      <QuickLog today={today} cycleStart={view.cycle.start} categories={categoryList(data)} onLog={log} />
      <Entries entries={view.entries} onDelete={(entry) => void remove(entry)} />
      <AllowanceSettings key={`${data.settings.allowanceEnabled}-${data.settings.allowanceCents}`} />
    </div>
  );
}

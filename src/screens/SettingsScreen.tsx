// Settings: the account list used for Paid from, categories, savings target, theme and data export.
import { useEffect, useId, useState, type FormEvent } from 'react';
import { applyTheme, getStoredTheme, type ThemeMode } from '@fawxzzy/app-kit/theme';
import { formatCents, monthlyBlock, type Account } from '../domain';
import { useFinanceState, useFinanceStore } from '../shell/FinanceProvider';
import { centsToInput, parseMoneyInput } from '../shell/money-input';
import { Link } from '../shell/router';
import { InlineNotice, Notice } from '../ui/Notice';
import { useAccountView } from '../account/AccountContext';
import { AccountSection } from './settings/AccountSection';
import { AccountSheet } from './settings/AccountSheet';
import { accountTypeLabel } from './settings/accounts';
import { billsRenamed, categoryList, categoryUsage } from './settings/categories';
import { CategorySheet } from './settings/CategorySheet';
import { downloadExport, exportFilename } from './settings/exportData';
import { BootScreen } from '../ui/BootScreen';
import './settings/settings.css';

const THEMES: readonly { id: ThemeMode; label: string; hint: string }[] = [
  { id: 'system', label: 'System', hint: 'Follows your phone' },
  { id: 'light', label: 'Light', hint: 'Always light' },
  { id: 'dark', label: 'Dark', hint: 'Always dark' },
];

export function SettingsScreen() {
  const store = useFinanceStore();
  const { data, today, status, notice } = useFinanceState();
  const signedIn = useAccountView().kind === 'signed-in';
  const [account, setAccount] = useState<Account | 'new' | null>(null);
  const [category, setCategory] = useState<string | 'new' | null>(null);
  const [theme, setTheme] = useState<ThemeMode>(() => getStoredTheme());
  const [target, setTarget] = useState<string | null>(null);
  const [targetProblem, setTargetProblem] = useState<string | null>(null);
  const targetId = useId();
  useEffect(() => () => store.dismissNotice(), [store]);

  if (status === 'loading') return <BootScreen variant="inline" text="Opening your bills…" />;

  const categories = categoryList(data);
  const savings = data.settings.savingsTargetCents;
  const block = monthlyBlock(data, today);

  async function saveAccount(next: Account): Promise<boolean> {
    const isNew = !data.accounts.some((entry) => entry.id === next.id);
    const ok = await store.upsert('accounts', next);
    if (ok) store.showNotice('info', isNew ? `${next.nickname} added to Paid from.` : `${next.nickname} saved.`);
    return ok;
  }
  async function removeAccount(gone: Account): Promise<boolean> {
    const ok = await store.remove('accounts', gone.id);
    if (ok) store.showNotice('info', `${gone.nickname} removed.`);
    return ok;
  }

  async function saveCategory(next: string, previous: string | null): Promise<boolean> {
    const base = categoryList(data);
    const list = previous === null ? [...base, next] : base.map((name) => (name.toLowerCase() === previous.toLowerCase() ? next : name));
    if (previous !== null) {
      for (const bill of billsRenamed(data.bills, previous, next)) {
        if (!(await store.upsert('bills', bill))) return false;
      }
    }
    const ok = await store.saveSettings({ ...data.settings, categories: list });
    if (ok) store.showNotice('info', previous === null ? `${next} added.` : `${previous} is now ${next}.`);
    return ok;
  }
  async function removeCategory(name: string): Promise<boolean> {
    const list = categoryList(data).filter((entry) => entry.toLowerCase() !== name.toLowerCase());
    const ok = await store.saveSettings({ ...data.settings, categories: list });
    if (ok) store.showNotice('info', `${name} removed.`);
    return ok;
  }

  async function saveTarget(event: FormEvent) {
    event.preventDefault();
    const text = (target ?? '').trim();
    const { savingsTargetCents: _old, ...rest } = data.settings;
    if (text === '') {
      setTargetProblem(null);
      if (await store.saveSettings(rest)) store.showNotice('info', 'Savings target cleared.');
      return;
    }
    const cents = parseMoneyInput(text);
    if (cents === null) {
      setTargetProblem('Type an amount like 200 or 200.50.');
      return;
    }
    setTargetProblem(null);
    if (await store.saveSettings({ ...rest, savingsTargetCents: cents })) {
      setTarget(null);
      store.showNotice('info', `Savings target set to ${formatCents(cents)} a month.`);
    }
  }

  function pickTheme(mode: ThemeMode) {
    applyTheme(mode);
    setTheme(mode);
  }

  function runExport() {
    if (downloadExport(data, today)) store.showNotice('info', `Saved ${exportFilename(today)}. It holds nicknames and last digits only, never full account numbers.`);
    else store.showNotice('warning', 'This browser could not start the download. Nothing was saved.');
  }

  const targetText = target ?? (savings !== undefined ? centsToInput(savings) : '');

  return (
    <div className="settings-screen">
      {notice ? <Notice notice={notice} onDismiss={store.dismissNotice} /> : null}

      <AccountSection />

      <section className="group" aria-labelledby="set-plan-title">
        <h2 id="set-plan-title" className="group-title">
          Money plan
        </h2>
        <ul className="rows">
          <li className="row-item">
            <Link to="/accounts" className="row set-link">
              <span className="row-main">
                <span className="row-name">Accounts and balances</span>
                <span className="row-sub">Balances, paycheck split, payoff dates</span>
              </span>
            </Link>
          </li>
          <li className="row-item">
            <Link to="/setasides" className="row set-link">
              <span className="row-main">
                <span className="row-name">Set-asides</span>
                <span className="row-sub">Fixed amounts moved out of each paycheck</span>
              </span>
            </Link>
          </li>
        </ul>
      </section>

      <section className="group" aria-labelledby="set-accounts-title">
        <h2 id="set-accounts-title" className="group-title">
          Paid from accounts
        </h2>
        <p className="group-note">The accounts you pick from when you add a bill or mark one paid.</p>
        {data.accounts.length === 0 ? (
          <p className="group-empty">No accounts yet. Add the ones you pay bills from.</p>
        ) : (
          <ul className="rows">
            {data.accounts.map((entry) => (
              <li key={entry.id} className="row-item">
                <button type="button" className="row" onClick={() => setAccount(entry)} aria-label={`Edit ${entry.nickname}`}>
                  <span className="row-main">
                    <span className="row-name">{entry.nickname}</span>
                    <span className="row-sub">
                      {accountTypeLabel(entry.type)}
                      {entry.last4 ? ` · ends ${entry.last4}` : ''}
                    </span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
        <button type="button" className="btn set-add" onClick={() => setAccount('new')}>
          Add an account
        </button>
      </section>

      <section className="group" aria-labelledby="set-categories-title">
        <h2 id="set-categories-title" className="group-title">
          Categories
        </h2>
        <p className="group-note">Used to file bills and to split the Summary.</p>
        <ul className="rows">
          {categories.map((name) => {
            const used = categoryUsage(data.bills, name);
            return (
              <li key={name} className="row-item">
                <button type="button" className="row" onClick={() => setCategory(name)} aria-label={`Edit ${name}`}>
                  <span className="row-main">
                    <span className="row-name">{name}</span>
                    <span className="row-sub">{used === 0 ? 'No bills' : `${used} ${used === 1 ? 'bill' : 'bills'}`}</span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
        <button type="button" className="btn set-add" onClick={() => setCategory('new')}>
          Add a category
        </button>
      </section>

      <section className="group" aria-labelledby="set-savings-title">
        <h2 id="set-savings-title" className="group-title">
          Savings target
        </h2>
        <form onSubmit={(event) => void saveTarget(event)} noValidate>
          <div className="field">
            <label className="field-label" htmlFor={targetId}>
              Set aside each month
            </label>
            <input
              id={targetId}
              className="input"
              inputMode="decimal"
              autoComplete="off"
              placeholder="0.00"
              value={targetText}
              onChange={(event) => setTarget(event.target.value)}
              aria-describedby="set-savings-hint"
            />
            <span id="set-savings-hint" className="field-hint">
              Dollars, like 200 or 200.50. Leave it empty for no target.
            </span>
          </div>
          {targetProblem ? <InlineNotice>{targetProblem}</InlineNotice> : null}
          <button type="submit" className="btn btn-primary">
            Save savings target
          </button>
        </form>
        <p className="group-note" data-testid="savings-effect">
          {block.takeHomeCents === 0
            ? 'Add a paycheck to see what is left each month after bills and this target.'
            : `After bills and this target: ${formatCents(block.leftPerMonthCents)} a month, ${formatCents(block.leftPerWeekCents)} a week, before food and gas.`}
        </p>
      </section>

      <section className="group" aria-labelledby="set-theme-title">
        <h2 id="set-theme-title" className="group-title">
          Theme
        </h2>
        <div className="set-theme" role="radiogroup" aria-labelledby="set-theme-title">
          {THEMES.map((entry) => (
            <div key={entry.id} className={`set-theme-option${entry.id === theme ? ' is-on' : ''}`}>
              <input
                id={`set-theme-${entry.id}`}
                type="radio"
                name="theme"
                value={entry.id}
                checked={entry.id === theme}
                aria-describedby={`set-theme-${entry.id}-hint`}
                onChange={() => pickTheme(entry.id)}
              />
              <label htmlFor={`set-theme-${entry.id}`} className="set-theme-label">
                {entry.label}
              </label>
              <span id={`set-theme-${entry.id}-hint`} className="field-hint set-theme-hint">
                {entry.hint}
              </span>
            </div>
          ))}
        </div>
        <p className="group-note">{signedIn ? 'Saved in this browser only. Your account does not keep the theme.' : 'Saved on this device.'}</p>
      </section>

      <section className="group" aria-labelledby="set-export-title">
        <h2 id="set-export-title" className="group-title">
          Data export
        </h2>
        <p className="group-note">
          {signedIn ? 'Download everything in your account as one JSON file.' : 'Download everything on this device as one JSON file.'} Accounts keep a nickname and last digits only.
        </p>
        <button type="button" className="btn set-add" onClick={runExport}>
          Download my data (JSON)
        </button>
      </section>

      {account !== null ? (
        <AccountSheet
          account={account === 'new' ? null : account}
          data={data}
          onSave={saveAccount}
          onRemove={removeAccount}
          onClose={() => setAccount(null)}
        />
      ) : null}
      {category !== null ? (
        <CategorySheet
          name={category === 'new' ? null : category}
          list={categories}
          usedBy={category === 'new' ? 0 : categoryUsage(data.bills, category)}
          onSave={saveCategory}
          onRemove={removeCategory}
          onClose={() => setCategory(null)}
        />
      ) : null}
    </div>
  );
}

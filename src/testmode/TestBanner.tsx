import { useState, useSyncExternalStore } from 'react';
import { addDays, isValidIsoDate, SAMPLE_PRESETS, type SamplePreset } from '../domain';
import { useFinanceState, useFinanceStore } from '../shell/FinanceProvider';
import { TEST_ACCOUNT_STATES, type TestAccount, type TestAccountState } from './account-states';
import { runPlaythrough, type PlaythroughReport } from './playthrough';

/** Shown only in test mode: says so on every screen, and holds the date, sample and playthrough tools. */
export function TestBanner({ account }: { account?: TestAccount }) {
  const store = useFinanceStore();
  const { today } = useFinanceState();
  const [open, setOpen] = useState(false);
  const [date, setDate] = useState(today);
  const [preset, setPreset] = useState<SamplePreset>('basic');
  const [report, setReport] = useState<PlaythroughReport | null>(null);
  const [running, setRunning] = useState(false);
  const accountState = useSyncExternalStore(
    account ? account.subscribe : () => () => undefined,
    () => account?.state() ?? 'local-only',
    () => 'local-only',
  );

  return (
    <section className="test-banner" aria-label="Test mode">
      <div className="test-banner-bar">
        <p>
          <strong>Test mode.</strong> Made-up sample data. Nothing is saved.
        </p>
        <button type="button" className="btn btn-quiet" aria-expanded={open} onClick={() => setOpen(!open)}>
          {open ? 'Hide tools' : 'Test tools'}
        </button>
      </div>
      {open ? (
        <div className="test-tools">
          <p className="test-today">Today is set to {today}</p>
          <div className="test-row">
            <label className="field">
              <span className="field-label">Jump to a date</span>
              <input className="input" type="date" value={date} onChange={(event) => setDate(event.target.value)} />
            </label>
            <button type="button" className="btn" onClick={() => isValidIsoDate(date) && store.setToday(date)}>
              Set today
            </button>
          </div>
          <div className="test-row">
            <button type="button" className="btn" onClick={() => store.setToday(addDays(today, -1))}>
              Day back
            </button>
            <button type="button" className="btn" onClick={() => store.setToday(addDays(today, 1))}>
              Day forward
            </button>
          </div>
          <div className="test-row">
            <label className="field">
              <span className="field-label">Sample bills</span>
              <select className="input" value={preset} onChange={(event) => setPreset(event.target.value as SamplePreset)}>
                {SAMPLE_PRESETS.map((name) => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))}
              </select>
            </label>
            <button type="button" className="btn" onClick={() => void store.loadSample(preset)}>
              Load
            </button>
          </div>
          {account ? (
            <div className="test-row">
              <label className="field">
                <span className="field-label">Account state</span>
                <select
                  className="input"
                  value={accountState}
                  onChange={(event) => {
                    const next = event.target.value as TestAccountState;
                    account.set(next);
                  }}
                >
                  {TEST_ACCOUNT_STATES.map((name) => (
                    <option key={name} value={name}>
                      {name}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          ) : null}
          <div className="test-row">
            <button
              type="button"
              className="btn btn-primary"
              disabled={running}
              onClick={() => {
                setRunning(true);
                void runPlaythrough(store).then((result) => {
                  setReport(result);
                  setRunning(false);
                });
              }}
            >
              Run playthrough
            </button>
          </div>
          {report ? (
            <div className="test-report" role="status">
              <p>
                <strong>{report.ok ? 'Playthrough passed' : 'Playthrough failed'}</strong> ({report.steps.filter((step) => step.ok).length} of{' '}
                {report.steps.length})
              </p>
              <ul>
                {report.steps.map((step) => (
                  <li key={step.name}>
                    {step.ok ? 'Pass' : 'Fail'}: {step.name} ({step.detail})
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}

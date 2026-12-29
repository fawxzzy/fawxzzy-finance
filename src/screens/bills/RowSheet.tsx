// What you can do to one row: edit, pause (with a reason) or resume, and delete (asks first, in the sheet).
import { useState } from 'react';
import { Link } from '../../shell/router';
import { InlineNotice } from '../../ui/Notice';
import { Sheet } from '../../ui/Sheet';
import { PAUSE_REASONS } from '../edit/draft';
import '../edit/edit.css';
import type { ListItem } from './model';

type Mode = 'menu' | 'pause' | 'delete';
const OTHER = 'other';

export interface RowActions {
  pause: (item: ListItem, reason: string) => Promise<boolean>;
  resume: (item: ListItem) => Promise<boolean>;
  remove: (item: ListItem) => Promise<boolean>;
}

export function RowSheet({ item, actions, onClose }: { item: ListItem; actions: RowActions; onClose: () => void }) {
  const [mode, setMode] = useState<Mode>('menu');
  const [pick, setPick] = useState<string>(PAUSE_REASONS[0] ?? OTHER);
  const [other, setOther] = useState('');
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  const isBill = item.kind === 'bill';

  async function run(work: () => Promise<boolean>) {
    setBusy(true);
    const ok = await work();
    setBusy(false);
    if (ok) onClose();
  }

  function submitPause() {
    const reason = pick === OTHER ? other.trim() : pick;
    if (reason === '') {
      setProblem('Say why it is paused, so you remember later.');
      return;
    }
    void run(() => actions.pause(item, reason));
  }

  if (mode === 'pause') {
    return (
      <Sheet title={`Pause ${item.name}`} onClose={onClose}>
        <p className="sheet-sub">A paused bill is kept, but it is left out of every total until you resume it.</p>
        <fieldset className="ed-choices bl-reasons">
          <legend className="field-label">Why is it paused?</legend>
          {[...PAUSE_REASONS, OTHER].map((reason) => (
            <label key={reason} className={`ed-choice${pick === reason ? ' is-picked' : ''}`}>
              <input type="radio" name="pause-reason" checked={pick === reason} onChange={() => setPick(reason)} />
              <span className="ed-choice-text">
                <span className="ed-choice-label">{reason === OTHER ? 'Another reason' : reason.charAt(0).toUpperCase() + reason.slice(1)}</span>
              </span>
            </label>
          ))}
        </fieldset>
        {pick === OTHER ? (
          <label className="field">
            <span className="field-label">Your reason</span>
            <input className="input" value={other} maxLength={80} autoComplete="off" onChange={(event) => setOther(event.target.value)} />
          </label>
        ) : null}
        {problem ? <InlineNotice>{problem}</InlineNotice> : null}
        <div className="sheet-buttons">
          <button type="button" className="btn btn-primary" onClick={submitPause} disabled={busy}>
            Pause it
          </button>
          <button type="button" className="btn" onClick={() => setMode('menu')} disabled={busy}>
            Back
          </button>
        </div>
      </Sheet>
    );
  }

  if (mode === 'delete') {
    return (
      <Sheet title={`Delete ${item.name}?`} onClose={onClose}>
        <p className="sheet-sub">
          This removes it and every paid or skipped mark saved for it. It cannot be undone.{isBill ? ' If you only want it out of the totals for now, pause it instead.' : ''}
        </p>
        <div className="sheet-buttons">
          <button type="button" className="btn btn-primary" onClick={() => void run(() => actions.remove(item))} disabled={busy}>
            Delete {item.name}
          </button>
          <button type="button" className="btn" onClick={() => setMode('menu')} disabled={busy}>
            Keep it
          </button>
        </div>
      </Sheet>
    );
  }

  return (
    <Sheet title={item.name} onClose={onClose}>
      <div className="sheet-buttons bl-menu">
        <Link to={`/bills/${item.id}`} className="btn" onClick={onClose}>
          Edit
        </Link>
        {isBill && item.state === 'paused' ? (
          <button type="button" className="btn" onClick={() => void run(() => actions.resume(item))} disabled={busy}>
            Resume
          </button>
        ) : null}
        {isBill && item.state === 'active' ? (
          <button type="button" className="btn" onClick={() => setMode('pause')}>
            Pause
          </button>
        ) : null}
        <button type="button" className="btn" onClick={() => setMode('delete')}>
          Delete
        </button>
        <button type="button" className="btn btn-quiet" onClick={onClose}>
          Close
        </button>
      </div>
      {!isBill ? <p className="sheet-note">To stop a paycheck, edit it and set an end date.</p> : null}
    </Sheet>
  );
}

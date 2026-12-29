import { useId, useState, type FormEvent } from 'react';
import { InlineNotice } from '../../ui/Notice';
import { Sheet } from '../../ui/Sheet';
import { checkCategoryName } from './categories';

/** Add (no `name`) or rename / remove one category. */
export function CategorySheet({
  name,
  list,
  usedBy,
  onSave,
  onRemove,
  onClose,
}: {
  name: string | null;
  list: readonly string[];
  /** How many bills carry this category. */
  usedBy: number;
  onSave: (next: string, previous: string | null) => Promise<boolean>;
  onRemove: (name: string) => Promise<boolean>;
  onClose: () => void;
}) {
  const [text, setText] = useState(name ?? '');
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const inputId = useId();
  const hintId = useId();

  async function run(action: () => Promise<boolean>) {
    setBusy(true);
    const ok = await action();
    setBusy(false);
    if (ok) onClose();
    else setProblem('Could not save that. Nothing was changed.');
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    const checked = checkCategoryName(text, list, name ?? undefined);
    if (!checked.ok) {
      setProblem(checked.problem);
      return;
    }
    setProblem(null);
    void run(() => onSave(checked.name, name));
  }

  function remove() {
    if (!name) return;
    if (usedBy > 0) {
      setProblem(`${usedBy} ${usedBy === 1 ? 'bill uses' : 'bills use'} ${name}. Move ${usedBy === 1 ? 'it' : 'them'} to another category first, then remove it.`);
      return;
    }
    void run(() => onRemove(name));
  }

  return (
    <Sheet title={name ? 'Edit category' : 'Add a category'} onClose={onClose}>
      <form onSubmit={submit} noValidate>
        <div className="field">
          <label className="field-label" htmlFor={inputId}>
            Name
          </label>
          <input
            id={inputId}
            className="input"
            autoComplete="off"
            value={text}
            onChange={(event) => setText(event.target.value)}
            maxLength={30}
            aria-describedby={name && usedBy > 0 ? hintId : undefined}
          />
          {name && usedBy > 0 ? (
            <span id={hintId} className="field-hint">
              Renaming changes it on {usedBy} {usedBy === 1 ? 'bill' : 'bills'} too.
            </span>
          ) : null}
        </div>
        {problem ? <InlineNotice>{problem}</InlineNotice> : null}
        <div className="sheet-buttons">
          <button type="submit" className="btn btn-primary" disabled={busy}>
            {name ? 'Save changes' : 'Add category'}
          </button>
          {name ? (
            <button type="button" className="btn" disabled={busy} onClick={remove}>
              Remove category
            </button>
          ) : null}
          <button type="button" className="btn btn-quiet" onClick={onClose}>
            Cancel
          </button>
        </div>
      </form>
    </Sheet>
  );
}

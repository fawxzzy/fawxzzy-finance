// Add or edit a bill or paycheck: a step-by-step form, then one review screen where any answer can be
// changed before saving. Everything is saved through the store (and so the repository interface).
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import type { FinanceData, IsoDate } from '../domain';
import { matchPath, navigate, usePath } from '../shell/router';
import { useFinanceState, useFinanceStore } from '../shell/FinanceProvider';
import { InlineNotice, Notice } from '../ui/Notice';
import {
  STEP_TITLE,
  allProblems,
  blankDraft,
  draftFromBill,
  draftFromPaycheck,
  planSave,
  stepProblems,
  stepsFor,
  type Draft,
  type EditKind,
  type StepId,
} from './edit/draft';
import { Review } from './edit/Review';
import { StepFields } from './edit/StepFields';
import { BootScreen } from '../ui/BootScreen';
import './edit/edit.css';

/** A fresh id for a stored record. */
export function newId(prefix: string): string {
  const random = typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  return `${prefix}-${random}`;
}

type Stage = StepId | 'review';

function EditForm({ initial, isNew, data, today }: { initial: Draft; isNew: boolean; data: FinanceData; today: IsoDate }) {
  const store = useFinanceStore();
  const { notice } = useFinanceState();
  const [draft, setDraft] = useState<Draft>(initial);
  const [stage, setStage] = useState<Stage>(isNew ? 'kind' : 'review');
  // Once the review screen has been seen, every "Change" returns to it.
  const [fromReview, setFromReview] = useState(!isNew);
  const [problems, setProblems] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);

  const steps = stepsFor(draft, isNew);
  const at = stage === 'review' ? steps.length : steps.indexOf(stage);

  // A notice left over from another screen ("Added ...", "paused ...") would read as news about this form.
  useEffect(() => {
    store.dismissNotice();
  }, [store]);

  useEffect(() => {
    heading.current?.focus({ preventScroll: true });
  }, [stage]);

  function go(next: Stage) {
    setProblems([]);
    setStage(next);
    if (next === 'review') setFromReview(true);
  }

  function next(event?: FormEvent) {
    event?.preventDefault();
    if (stage === 'review') {
      void save();
      return;
    }
    const found = stepProblems(draft, stage);
    if (found.length > 0) {
      setProblems(found);
      return;
    }
    go(fromReview || at + 1 >= steps.length ? 'review' : (steps[at + 1] ?? 'review'));
  }

  function back() {
    if (stage === 'review') {
      if (isNew) go(steps[steps.length - 1] ?? 'name');
      else navigate('/bills');
      return;
    }
    if (fromReview) go('review');
    else if (at > 0) go(steps[at - 1] ?? 'name');
    else navigate('/bills');
  }

  function pickKind(kind: EditKind) {
    setDraft(blankDraft(kind, today, data));
  }

  async function save() {
    const found = allProblems(draft, isNew);
    const first = found[0];
    if (first) {
      setStage(first.step);
      setFromReview(true);
      setProblems(found.filter((problem) => problem.step === first.step).map((problem) => problem.text));
      return;
    }
    setSaving(true);
    const plan = planSave(draft, data, newId);
    let ok = true;
    if (plan.account) ok = await store.upsert('accounts', plan.account);
    if (ok && plan.bill) ok = await store.upsert('bills', plan.bill);
    if (ok && plan.paycheck) ok = await store.upsert('paychecks', plan.paycheck);
    for (const other of plan.unflagged) {
      if (ok) ok = await store.upsert('paychecks', other);
    }
    setSaving(false);
    if (ok) {
      const name = draft.name.trim();
      store.showNotice('info', isNew ? `Added ${name}.` : `Saved changes to ${name}.`);
      navigate('/bills');
    }
  }

  const title = stage === 'review' ? 'Review before you save' : STEP_TITLE[stage];
  const isBill = draft.kind === 'bill';
  const saveLabel = isNew ? (isBill ? 'Save bill' : 'Save paycheck') : 'Save changes';
  const nextLabel = stage === 'review' ? saveLabel : fromReview ? 'Back to review' : 'Next';
  const backLabel = stage === 'review' ? (isNew ? 'Back' : 'Cancel') : at > 0 ? 'Back' : 'Cancel';

  return (
    <form className="ed" onSubmit={next} noValidate aria-labelledby="ed-title">
      <p className="ed-progress">
        {stage === 'review' ? 'Last step' : `Step ${at + 1} of ${steps.length}`}
        <span className="ed-bar" aria-hidden="true">
          <span className="ed-bar-fill" style={{ width: `${Math.round(((stage === 'review' ? steps.length : at + 1) / (steps.length + 1)) * 100)}%` }} />
        </span>
      </p>
      <h2 id="ed-title" className="ed-title" tabIndex={-1} ref={heading}>
        {title}
      </h2>
      {isBill || stage === 'kind' ? null : <p className="ed-kind">Paycheck</p>}
      {!isNew && stage === 'review' ? <p className="ed-sub">Editing {initial.name}. Change anything below, then save.</p> : null}
      {notice ? <Notice notice={notice} onDismiss={store.dismissNotice} /> : null}
      {stage === 'review' ? (
        <Review draft={draft} data={data} today={today} onChange={(step) => go(step)} />
      ) : (
        <StepFields step={stage} draft={draft} isNew={isNew} data={data} change={setDraft} pickKind={pickKind} />
      )}
      {problems.map((text) => (
        <InlineNotice key={text}>{text}</InlineNotice>
      ))}
      <div className="ed-buttons">
        <button type="submit" className="btn btn-primary" disabled={saving}>
          {nextLabel}
        </button>
        {stage !== 'review' && fromReview ? null : (
          <button type="button" className="btn" onClick={back} disabled={saving}>
            {backLabel}
          </button>
        )}
      </div>
    </form>
  );
}

export function EditScreen() {
  const path = usePath();
  const { status, data, today } = useFinanceState();
  const id = matchPath('/bills/:id', path)?.params.id ?? 'new';
  // The form only reads its first draft, so it is built once per item, not on every render of this screen.
  const initial = useMemo(() => {
    if (status === 'loading' || id === 'new') return null;
    const bill = data.bills.find((candidate) => candidate.id === id);
    if (bill) return draftFromBill(bill, data, today);
    const paycheck = data.paychecks.find((candidate) => candidate.id === id);
    return paycheck ? draftFromPaycheck(paycheck, data, today) : null;
  }, [status, id, data, today]);

  if (status === 'loading') return <BootScreen variant="inline" text="Opening your bills…" />;

  if (id === 'new') {
    return <EditForm key="new" initial={blankDraft('bill', today, data)} isNew data={data} today={today} />;
  }
  if (!initial) {
    return (
      <div className="placeholder">
        <h2 className="group-title">Not found</h2>
        <p>That bill or paycheck is not here any more.</p>
      </div>
    );
  }
  return <EditForm key={id} initial={initial} isNew={false} data={data} today={today} />;
}

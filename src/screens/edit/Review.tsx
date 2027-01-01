// The review screen: every answer in one list, each with a Change button, before anything is saved.
import { BILL_COLOR_LABEL, billIconLabel, compare, isBillColor, isBillIcon, isStoredBillColor, formatCents, formatShort, formatWithWeekday, isValidIsoDate, parseIso, type FinanceData, type IsoDate } from '../../domain';
import { parseMoneyInput } from '../../shell/money-input';
import { BILL_TYPE_LABEL, describeSchedule } from '../bills/model';
import { NEW_ACCOUNT, canSaveForIt, endWithNoDateAhead, nextScheduledDate, parseApr, savedSchedule, usesEndDate, type Draft, type StepId } from './draft';

export interface ReviewRow {
  label: string;
  value: string;
  step: StepId;
}

const yes = (flag: boolean): string => (flag ? 'On' : 'Off');

function plainDate(date: string): string {
  if (!isValidIsoDate(date)) return 'Not set';
  return `${formatWithWeekday(date)}, ${parseIso(date).year}`;
}

/** The form never shows a past start: one already running (or kept as the earlier rule of a change) says so instead. */
function startLabel(draft: Draft): string {
  if (draft.start !== '') return plainDate(draft.start);
  const hiddenStart = draft.base?.hiddenStart ?? '';
  const saved = savedSchedule(draft);
  // A changed date or rule keeps the earlier rule for the past (Schedule.previous), so the item has still started.
  return saved.previous !== undefined || (hiddenStart !== '' && saved.start === hiddenStart) ? 'Already started' : 'No start date';
}

/**
 * With `today` (editing), the Next date row shows where the saved schedule really lands next (a new month day moves
 * it); an item with no date left says when it ended instead (round 7: never its past anchor called "next").
 */
export function reviewRows(draft: Draft, data: FinanceData, today?: IsoDate): ReviewRow[] {
  const isBill = draft.kind === 'bill';
  const cents = parseMoneyInput(draft.amount);
  // Describes what will be stored (an untouched Feb 29 bill stays "every Feb 29", not the Feb 28 shown as next).
  const schedule = savedSchedule(draft);
  const accountName = (id: string): string => {
    const account = data.accounts.find((candidate) => candidate.id === id);
    return account ? (account.last4 ? `${account.nickname} (ends in ${account.last4})` : account.nickname) : 'None';
  };
  const rows: ReviewRow[] = [{ label: 'Name', value: draft.name.trim() || 'Not set', step: 'name' }];
  if (isBill) rows.push({ label: 'Bill type', value: BILL_TYPE_LABEL[draft.billType], step: 'type' });
  rows.push({ label: 'Amount', value: cents === null ? 'Not set' : formatCents(cents), step: 'amount' });
  rows.push({
    label: 'Repeats',
    value: describeSchedule(schedule, draft.repeats === 'contract' && draft.contractInterval !== '' ? draft.contractInterval : undefined),
    step: isBill && draft.billType === 'one_time' ? 'due' : 'repeats',
  });
  if (draft.repeats !== 'irregular') {
    const contract = draft.repeats === 'contract' && draft.contractInterval !== '' ? draft.contractInterval : undefined;
    const next = draft.base && today && draft.repeats !== 'one_time' && isValidIsoDate(draft.anchor) ? nextScheduledDate(schedule, draft.kind, today, contract) : draft.anchor;
    // An item with no date left (its end passed) has no next date: say when it ended, never its past anchor.
    const endsOn = today && draft.repeats !== 'one_time' && isValidIsoDate(draft.anchor) ? endWithNoDateAhead(schedule, draft.kind, today, contract) : undefined;
    const value = endsOn === undefined ? plainDate(next) : today !== undefined && compare(endsOn, today) < 0 ? `Ended ${plainDate(endsOn)}` : `None left: it ends ${plainDate(endsOn)}`;
    rows.push({ label: draft.repeats === 'one_time' ? 'Date' : 'Next date', value, step: 'due' });
    if (draft.repeats !== 'one_time') {
      rows.push({ label: 'Starts', value: startLabel(draft), step: 'dates' });
      if (usesEndDate(draft)) rows.push({ label: 'Ends', value: draft.end === '' ? 'Never' : plainDate(draft.end), step: 'dates' });
    }
  }
  rows.push({ label: isBill ? 'Paid from' : 'Deposits to', value: accountName(draft.accountId), step: 'account' });
  rows.push({
    label: 'Icon',
    value: isBillIcon(draft.icon) ? billIconLabel(draft.icon) : 'None',
    step: 'look',
  });
  rows.push({
    label: 'Color',
    value: isBillColor(draft.color) ? BILL_COLOR_LABEL[draft.color] : isStoredBillColor(draft.color) ? 'Custom' : isBill ? 'Automatic' : 'None',
    step: 'look',
  });
  if (isBill) {
    rows.push({ label: 'Category', value: draft.category.trim() || 'None', step: 'category' });
    rows.push({ label: 'Date is a guess', value: yes(draft.dateIsEstimate), step: 'options' });
    rows.push({ label: 'Auto mark paid', value: yes(draft.autoMarkPaid), step: 'options' });
    if (canSaveForIt(draft)) rows.push({ label: 'Save for it', value: yes(draft.saveForIt), step: 'options' });
    rows.push({ label: 'Notes', value: draft.notes.trim() || 'None', step: 'notes' });
    if (draft.billType === 'payoff') {
      const balance = parseMoneyInput(draft.balance);
      rows.push({
        label: 'Pays down',
        value: draft.payAccountId === NEW_ACCOUNT ? `${draft.newAccountName.trim() || 'New loan'}${draft.newAccountLast4 ? ` (ends in ${draft.newAccountLast4})` : ''}` : accountName(draft.payAccountId),
        step: 'payoff',
      });
      rows.push({ label: 'Balance left', value: balance === null ? 'Not set' : formatCents(balance), step: 'payoff' });
      rows.push({ label: 'Balance as of', value: isValidIsoDate(draft.balanceAsOf) ? `${formatShort(draft.balanceAsOf)}, ${parseIso(draft.balanceAsOf).year}` : 'Not set', step: 'payoff' });
      const apr = parseApr(draft.apr);
      rows.push({ label: 'Interest rate', value: apr === null ? 'Not set' : `${apr}% a year`, step: 'payoff' });
    }
  } else {
    rows.push({ label: 'Holiday rule', value: draft.holidayRule === 'before' ? 'Business day before' : 'Business day after', step: 'paycheck' });
    rows.push({ label: 'Sets my pay cycles', value: yes(draft.isPrimary), step: 'paycheck' });
  }
  return rows;
}

export function Review({ draft, data, today, onChange }: { draft: Draft; data: FinanceData; today?: IsoDate; onChange: (step: StepId) => void }) {
  const rows = reviewRows(draft, data, today);
  return (
    <dl className="ed-review">
      {rows.map((row) => (
        <div key={`${row.step}:${row.label}`} className="ed-review-row">
          <dt>{row.label}</dt>
          <dd>{row.value}</dd>
          <button type="button" className="btn btn-quiet" onClick={() => onChange(row.step)} aria-label={`Change ${row.label.toLowerCase()}`}>
            Change
          </button>
        </div>
      ))}
    </dl>
  );
}

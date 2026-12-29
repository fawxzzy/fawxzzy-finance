// The fields of each step of the add / edit form. Every input has a visible label, so screen readers get it
// for free; nothing here validates (draft.ts does) and nothing here saves (EditScreen does).
import { useId, type ReactNode } from 'react';
import { BILL_COLOR_LABEL, BILL_COLOR_NAMES, BILL_ICONS, MAX_NOTES_LENGTH, isDebtAccount, type Account, type BillType, type FinanceData } from '../../domain';
import { BillIcon } from '../../ui/BillIcon';
import { MAX_CATEGORY_LENGTH, categoryList } from '../settings/categories';
import { BILL_TYPES, BILL_TYPE_HELP, BILL_TYPE_LABEL } from '../bills/model';
import {
  BILL_REPEATS,
  CONTRACT_INTERVALS,
  NEW_ACCOUNT,
  PAYCHECK_REPEATS,
  canSaveForIt,
  endIsRequired,
  usesEndDate,
  withAnchor,
  withBillType,
  withRepeats,
  type Draft,
  type EditKind,
  type StepId,
} from './draft';

interface Choice<T extends string> {
  value: T;
  label: string;
  help?: string;
}

function Choices<T extends string>({
  legend,
  name,
  value,
  options,
  onChange,
}: {
  legend: string;
  name: string;
  value: T | '';
  options: ReadonlyArray<Choice<T>>;
  onChange: (value: T) => void;
}) {
  return (
    <fieldset className="ed-choices">
      <legend className="field-label">{legend}</legend>
      {options.map((option) => (
        <ChoiceCard key={option.value} option={option} name={name} picked={value === option.value} onPick={() => onChange(option.value)} />
      ))}
    </fieldset>
  );
}

// A card is a div, not a label: the label element holds the name alone and the hint sits beside it
// (aria-describedby), so a screen reader names the control by its label and reads the hint after it.
// The label's ::after covers the whole card (edit.css), so tapping anywhere on it still picks it.
function ChoiceCard<T extends string>({ option, name, picked, onPick }: { option: Choice<T>; name: string; picked: boolean; onPick: () => void }) {
  const id = useId();
  return (
    <div className={`ed-choice${picked ? ' is-picked' : ''}`}>
      <input id={id} type="radio" name={name} value={option.value} checked={picked} onChange={onPick} aria-describedby={option.help ? `${id}-h` : undefined} />
      <span className="ed-choice-text">
        <label htmlFor={id} className="ed-choice-label">
          {option.label}
        </label>
        {option.help ? (
          <span id={`${id}-h`} className="field-hint">
            {option.help}
          </span>
        ) : null}
      </span>
    </div>
  );
}

function Toggle({ label, help, checked, onChange }: { label: string; help: string; checked: boolean; onChange: (value: boolean) => void }) {
  const id = useId();
  return (
    <div className="ed-choice ed-toggle">
      <input id={id} type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)} aria-describedby={`${id}-h`} />
      <span className="ed-choice-text">
        <label htmlFor={id} className="ed-choice-label">
          {label}
        </label>
        <span id={`${id}-h`} className="field-hint">
          {help}
        </span>
      </span>
    </div>
  );
}

function Notes({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const id = useId();
  return (
    <div className="field">
      <label htmlFor={`${id}-i`} className="field-label">
        Notes
      </label>
      <textarea
        id={`${id}-i`}
        aria-describedby={`${id}-h`}
        className="input ed-notes"
        value={value}
        rows={4}
        maxLength={MAX_NOTES_LENGTH}
        onChange={(event) => onChange(event.target.value)}
      />
      <span id={`${id}-h`} className="field-hint">
        Optional. Anything to remember, like a login hint or a cancel date. Up to {MAX_NOTES_LENGTH} characters. Never type a full account number.
      </span>
    </div>
  );
}

function Text({
  label,
  hint,
  value,
  onChange,
  inputMode,
  maxLength,
  required,
}: {
  label: string;
  hint?: ReactNode;
  value: string;
  onChange: (value: string) => void;
  inputMode?: 'decimal' | 'numeric' | 'text';
  maxLength?: number;
  required?: boolean;
}) {
  const id = useId();
  return (
    <div className="field">
      <label htmlFor={`${id}-i`} className="field-label">
        {label}
      </label>
      <input
        id={`${id}-i`}
        aria-describedby={hint ? `${id}-h` : undefined}
        className="input"
        value={value}
        inputMode={inputMode}
        maxLength={maxLength}
        autoComplete="off"
        required={required}
        enterKeyHint="next"
        onChange={(event) => onChange(event.target.value)}
      />
      {hint ? (
        <span id={`${id}-h`} className="field-hint">
          {hint}
        </span>
      ) : null}
    </div>
  );
}

function DateField({ label, hint, value, onChange, optional }: { label: string; hint?: string; value: string; onChange: (value: string) => void; optional?: boolean }) {
  return (
    <div className="field">
      <label>
        <span className="field-label">{label}</span>
        <input className="input" type="date" value={value} onChange={(event) => onChange(event.target.value)} />
      </label>
      {hint ? <span className="field-hint">{hint}</span> : null}
      {optional && value !== '' ? (
        <button type="button" className="btn btn-quiet ed-clear" onClick={() => onChange('')}>
          Clear {label.toLowerCase()}
        </button>
      ) : null}
    </div>
  );
}

function accountLabel(account: Account): string {
  return account.last4 ? `${account.nickname} (ends in ${account.last4})` : account.nickname;
}

export interface StepProps {
  step: StepId;
  draft: Draft;
  isNew: boolean;
  data: FinanceData;
  /** Takes an updater, not a draft: two changes before a render (icon, then color) must both stick. */
  change: (update: (current: Draft) => Draft) => void;
  /** The kind step starts a fresh draft of the other kind. */
  pickKind: (kind: EditKind) => void;
}

export function StepFields({ step, draft, data, change, pickKind }: StepProps) {
  const set = (patch: Partial<Draft>) => change((current) => ({ ...current, ...patch }));
  const isBill = draft.kind === 'bill';

  switch (step) {
    case 'kind':
      return (
        <Choices
          legend="Pick one"
          name="kind"
          value={draft.kind}
          onChange={pickKind}
          options={[
            { value: 'bill', label: 'A bill', help: 'Money going out on a schedule, like rent or a phone plan.' },
            { value: 'paycheck', label: 'A paycheck', help: 'Money coming in on a schedule, like your job or a side gig.' },
          ]}
        />
      );
    case 'name':
      return (
        <Text
          label="Name"
          value={draft.name}
          onChange={(name) => set({ name })}
          maxLength={80}
          required
          hint={isBill ? 'For example: Rent, Phone, Car payment.' : 'For example: Main job, Side work.'}
        />
      );
    case 'type':
      return (
        <Choices
          legend="Bill type"
          name="billType"
          value={draft.billType}
          onChange={(value: BillType) => change((current) => withBillType(current, value))}
          options={BILL_TYPES.map((type) => ({ value: type, label: BILL_TYPE_LABEL[type], help: BILL_TYPE_HELP[type] }))}
        />
      );
    case 'amount':
      return (
        <Text
          label="Amount in dollars"
          value={draft.amount}
          onChange={(amount) => set({ amount })}
          inputMode="decimal"
          required
          hint={
            !isBill
              ? 'Your take-home pay. It can be an estimate; you enter the real amount when it arrives.'
              : draft.billType === 'variable'
                ? 'A typical amount. You enter the real one when you mark it paid.'
                : 'Dollars and cents, like 900.00.'
          }
        />
      );
    case 'repeats':
      return (
        <label className="field">
          <span className="field-label">Repeats</span>
          <select className="input" value={draft.repeats} onChange={(event) => {
              const repeats = event.target.value as Draft['repeats'];
              change((current) => withRepeats(current, repeats));
            }}>
            {(isBill ? BILL_REPEATS : PAYCHECK_REPEATS).map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </label>
      );
    case 'due': {
      const dateLabel = isBill ? (draft.repeats === 'one_time' ? 'Due date' : 'Next due date') : draft.repeats === 'one_time' ? 'Payday' : 'A payday it counts from';
      const dateHint =
        draft.repeats === 'weekly' || draft.repeats === 'biweekly'
          ? 'It repeats on this weekday. Pick the next one, not a past date.'
          : isBill
            ? 'Pick the next due date. Dates in the past would show up as overdue.'
            : 'Pick one real payday. Every other payday is counted from it.';
      return (
        <>
          <DateField label={dateLabel} hint={dateHint} value={draft.anchor} onChange={(anchor) => change((current) => withAnchor(current, anchor))} />
          {draft.repeats === 'monthly' || draft.repeats === 'every_n_months' ? (
            <Text label="Day of the month" inputMode="numeric" maxLength={2} value={draft.dayOfMonth} onChange={(dayOfMonth) => set({ dayOfMonth })} hint="A day past the end of a short month moves to its last day." />
          ) : null}
          {draft.repeats === 'every_n_months' ? (
            <Text label="Every how many months" inputMode="numeric" maxLength={3} value={draft.everyMonths} onChange={(everyMonths) => set({ everyMonths })} />
          ) : null}
          {draft.repeats === 'semimonthly' ? (
            <>
              <Text label="First day of the month" inputMode="numeric" maxLength={2} value={draft.dayOfMonth} onChange={(dayOfMonth) => set({ dayOfMonth })} />
              <Text label="Second day of the month" inputMode="numeric" maxLength={2} value={draft.secondDayOfMonth} onChange={(secondDayOfMonth) => set({ secondDayOfMonth })} />
            </>
          ) : null}
        </>
      );
    }
    case 'dates':
      return (
        <>
          <DateField label="Start date" optional value={draft.start} onChange={(start) => set({ start })} hint="Optional. Nothing is counted before it." />
          {usesEndDate(draft) ? (
            <DateField
              label="End date"
              optional={!endIsRequired(draft)}
              value={draft.end}
              onChange={(end) => set({ end })}
              hint={endIsRequired(draft) ? 'Required. Nothing is counted after it.' : 'Optional. Leave it empty if it keeps going.'}
            />
          ) : null}
          {draft.repeats === 'contract' ? (
            <Choices
              legend="How often the contract pays"
              name="contractInterval"
              value={draft.contractInterval}
              options={CONTRACT_INTERVALS}
              onChange={(contractInterval) => set({ contractInterval })}
            />
          ) : null}
        </>
      );
    case 'account':
      return (
        <div className="field">
          <label htmlFor="ed-account" className="field-label">
            {isBill ? 'Paid from' : 'Deposits to'}
          </label>
          <select id="ed-account" aria-describedby="ed-account-hint" className="input" value={draft.accountId} onChange={(event) => set({ accountId: event.target.value })}>
            <option value="">None</option>
            {data.accounts.map((account) => (
              <option key={account.id} value={account.id}>
                {accountLabel(account)}
              </option>
            ))}
          </select>
          <span id="ed-account-hint" className="field-hint">
            {data.accounts.length === 0 ? 'You have no accounts yet. Skip this now and add them in Settings.' : 'Optional. Your accounts are listed in Settings.'}
          </span>
        </div>
      );
    case 'look':
      return (
        <>
          <div className="field">
            <span id="ed-icon-label" className="field-label">
              Icon
            </span>
            <div className="ed-looks" role="group" aria-labelledby="ed-icon-label">
              <button type="button" className="btn ed-look" aria-pressed={draft.icon === ''} onClick={() => set({ icon: '' })}>
                <span className="ed-look-none" aria-hidden="true">
                  &ndash;
                </span>
                <span className="ed-look-text">None</span>
              </button>
              {BILL_ICONS.map((icon) => (
                <button key={icon.id} type="button" className="btn ed-look" aria-pressed={draft.icon === icon.id} onClick={() => set({ icon: icon.id })}>
                  <BillIcon id={icon.id} size={24} />
                  <span className="ed-look-text">{icon.label}</span>
                </button>
              ))}
            </div>
          </div>
          <div className="field">
            <span id="ed-color-label" className="field-label">
              Color
            </span>
            <div className="ed-looks" role="group" aria-labelledby="ed-color-label">
              <button type="button" className="btn ed-look" aria-pressed={draft.color === ''} onClick={() => set({ color: '' })}>
                <span className="ed-look-none" aria-hidden="true">
                  &ndash;
                </span>
                <span className="ed-look-text">Automatic</span>
              </button>
              {BILL_COLOR_NAMES.map((name) => (
                <button key={name} type="button" className="btn ed-look" aria-pressed={draft.color === name} onClick={() => set({ color: name })}>
                  <span className="ed-swatch" style={{ ['--swatch' as string]: `var(--cal-${name})` }} aria-hidden="true" />
                  <span className="ed-look-text">{BILL_COLOR_LABEL[name]}</span>
                </button>
              ))}
            </div>
            <span className="field-hint">Optional. The color is the bill's dot on the Calendar; the icon shows beside the bill's name on the Bills list and the Calendar day list.</span>
          </div>
        </>
      );
    case 'notes':
      return <Notes value={draft.notes} onChange={(notes) => set({ notes })} />;
    case 'category': {
      const chips = categoryList(data);
      return (
        <>
          <Text label="Category" value={draft.category} onChange={(category) => set({ category })} maxLength={MAX_CATEGORY_LENGTH} hint="Optional. Pick one below or type your own. Edit the list in Settings." />
          <div className="ed-chips" role="group" aria-label="Categories">
            {chips.map((chip) => (
              <button key={chip} type="button" className="btn ed-chip" aria-pressed={draft.category === chip} onClick={() => set({ category: chip })}>
                {chip}
              </button>
            ))}
          </div>
        </>
      );
    }
    case 'options':
      return (
        <div className="ed-toggles">
          <Toggle label="The date is a guess" help="Shows a ~ before the date until you mark it paid." checked={draft.dateIsEstimate} onChange={(dateIsEstimate) => set({ dateIsEstimate })} />
          <Toggle
            label="Auto mark paid"
            help="Marks itself paid once its date passes. Off means you confirm each one."
            checked={draft.autoMarkPaid}
            onChange={(autoMarkPaid) => set({ autoMarkPaid })}
          />
          {canSaveForIt(draft) ? (
            <Toggle
              label="Save for it"
              help="Sets a small share aside every pay cycle so the bill is already covered when it lands."
              checked={draft.saveForIt}
              onChange={(saveForIt) => set({ saveForIt })}
            />
          ) : null}
        </div>
      );
    case 'payoff': {
      const debts = data.accounts.filter(isDebtAccount);
      return (
        <>
          <label className="field">
            <span className="field-label">Loan or card this pays down</span>
            <select className="input" value={draft.payAccountId} onChange={(event) => set({ payAccountId: event.target.value })}>
              <option value="">Choose one</option>
              {debts.map((account) => (
                <option key={account.id} value={account.id}>
                  {accountLabel(account)}
                </option>
              ))}
              <option value={NEW_ACCOUNT}>Add a new loan</option>
            </select>
          </label>
          {draft.payAccountId === NEW_ACCOUNT ? (
            <>
              <Text label="Loan nickname" value={draft.newAccountName} onChange={(newAccountName) => set({ newAccountName })} maxLength={60} hint="For example: Car loan." />
              <Text
                label="Last 4 digits (optional)"
                inputMode="numeric"
                maxLength={4}
                value={draft.newAccountLast4}
                onChange={(newAccountLast4) => set({ newAccountLast4 })}
                hint="Only the last 4. The full account number is never stored."
              />
            </>
          ) : null}
          <Text label="Balance left, in dollars" inputMode="decimal" value={draft.balance} onChange={(balance) => set({ balance })} hint="Goes down as you mark payments paid." />
          <DateField label="Balance as of" value={draft.balanceAsOf} onChange={(balanceAsOf) => set({ balanceAsOf })} hint="The date that balance was true, so an old number is labeled old." />
          <Text label="Interest rate, percent a year (optional)" inputMode="decimal" value={draft.apr} onChange={(apr) => set({ apr })} hint="Used for the estimated payoff date. For example: 6.5." />
        </>
      );
    }
    case 'paycheck':
      return (
        <>
          <Choices
            legend="When payday falls on a weekend or bank holiday"
            name="holidayRule"
            value={draft.holidayRule}
            onChange={(holidayRule) => set({ holidayRule })}
            options={[
              { value: 'before', label: 'Pay me the business day before', help: 'The usual choice.' },
              { value: 'after', label: 'Pay me the business day after' },
            ]}
          />
          <div className="ed-toggles">
            <Toggle
              label="Use this paycheck for my pay cycles"
              help="Your cycles run from one of these paydays to the next. Only one paycheck sets them."
              checked={draft.isPrimary}
              onChange={(isPrimary) => set({ isPrimary })}
            />
          </div>
        </>
      );
    default:
      return null;
  }
}

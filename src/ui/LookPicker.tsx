// The icon and colour pickers shared by every form that styles a record: the bill and paycheck form
// (Add/Edit steps) and the set-aside sheet. Buttons you press, 44px tall at least, one choice per group.
// `onChange` gets a PATCH; the caller must merge it with a functional update (`setDraft(d => ({ ...d, ...patch }))`),
// so an icon tap followed straight away by a colour tap keeps both.
import './look-picker.css';
import { BILL_COLOR_LABEL, BILL_COLOR_NAMES, BILL_ICONS } from '../domain';
import { BillIcon } from './BillIcon';

export interface LookValue {
  icon: string;
  color: string;
}

export function LookPicker({
  idPrefix,
  value,
  onChange,
  colorNoneLabel = 'None',
  hint,
}: {
  /** Makes the two group labels unique when more than one picker is on the page. */
  idPrefix: string;
  value: LookValue;
  onChange: (patch: Partial<LookValue>) => void;
  /** What the "no colour" button says: a bill says "Automatic" (its colour comes from its id). */
  colorNoneLabel?: string;
  hint?: string;
}) {
  const hintId = `${idPrefix}-look-hint`;
  const described = hint ? hintId : undefined;
  return (
    <>
      <div className="field">
        <span id={`${idPrefix}-icon-label`} className="field-label">
          Icon
        </span>
        <div className="ed-looks" role="group" aria-labelledby={`${idPrefix}-icon-label`} aria-describedby={described}>
          <button type="button" className="btn ed-look" aria-pressed={value.icon === ''} onClick={() => onChange({ icon: '' })}>
            <span className="ed-look-none" aria-hidden="true">
              &ndash;
            </span>
            <span className="ed-look-text">None</span>
          </button>
          {BILL_ICONS.map((icon) => (
            <button key={icon.id} type="button" className="btn ed-look" aria-pressed={value.icon === icon.id} onClick={() => onChange({ icon: icon.id })}>
              <BillIcon id={icon.id} size={24} />
              <span className="ed-look-text">{icon.label}</span>
            </button>
          ))}
        </div>
      </div>
      <div className="field">
        <span id={`${idPrefix}-color-label`} className="field-label">
          Color
        </span>
        <div className="ed-looks" role="group" aria-labelledby={`${idPrefix}-color-label`} aria-describedby={described}>
          <button type="button" className="btn ed-look" aria-pressed={value.color === ''} onClick={() => onChange({ color: '' })}>
            <span className="ed-look-none" aria-hidden="true">
              &ndash;
            </span>
            <span className="ed-look-text">{colorNoneLabel}</span>
          </button>
          {BILL_COLOR_NAMES.map((name) => (
            <button key={name} type="button" className="btn ed-look" aria-pressed={value.color === name} onClick={() => onChange({ color: name })}>
              <span className="ed-swatch" style={{ ['--swatch' as string]: `var(--cal-${name})` }} aria-hidden="true" />
              <span className="ed-look-text">{BILL_COLOR_LABEL[name]}</span>
            </button>
          ))}
        </div>
        {hint ? (
          <span id={hintId} className="field-hint">
            {hint}
          </span>
        ) : null}
      </div>
    </>
  );
}

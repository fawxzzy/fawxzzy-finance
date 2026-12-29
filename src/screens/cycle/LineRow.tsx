import { formatCents, formatShort, formatWithWeekday, hasLook, type CycleLine, type OccurrenceRecord, type Styled } from '../../domain';
import { BillBadge } from '../../ui/BillIcon';
import { CheckIcon } from '../../ui/icons';
import { describeLine } from './describe';
import { SwipeRow } from './SwipeRow';

export function LineRow({
  line,
  record,
  onOpen,
  onSwipe,
  accent,
  look,
}: {
  line: CycleLine;
  /** The stored mark for this row, when there is one (shows the paid date). */
  record: OccurrenceRecord | undefined;
  onOpen: (line: CycleLine) => void;
  onSwipe: (line: CycleLine) => void;
  /** A colour chip before the name (the Calendar shows each bill in its own colour). Decorative; the name says it all. */
  accent?: string;
  /** The icon and colour of the bill, paycheck or set-aside behind the row: a badge replaces the chip when it has either. */
  look?: (Styled & { fallback?: string }) | undefined;
}) {
  const facts = describeLine(line);
  const dateText = line.date ? `${facts.datePrefix}${formatWithWeekday(line.date)}` : '';
  const paidOn = facts.confirmed && record?.actualDate && record.actualDate !== line.date ? ` · on ${formatShort(record.actualDate)}` : '';
  const verb = facts.kind === 'paycheck' ? 'received' : 'paid';
  const label = [
    line.name,
    dateText && `${facts.datePrefix ? 'around ' : ''}${dateText.replace('~', '')}`,
    `${formatCents(line.amountCents)} ${facts.caption}`,
    ...facts.tags,
    facts.hint,
    facts.actionable ? (facts.pending ? `Opens mark ${verb}.` : 'Opens details.') : '',
  ]
    .filter(Boolean)
    .join('. ');

  const body = (
    <>
      <span className="row-main">
        <span className="row-name">
          {look && hasLook(look) ? (
            <BillBadge bill={look} size={16} {...(look.fallback !== undefined ? { fallback: look.fallback } : {})} />
          ) : accent ? (
            <span className="row-swatch" style={{ background: accent }} aria-hidden="true" />
          ) : null}
          <span className={facts.struck ? 'struck' : undefined}>{line.name}</span>
          {facts.tags.map((tag) => (
            <span key={tag} className={`tag tag-${tag === 'Unconfirmed' ? 'amber' : 'plain'}`}>
              {tag}
            </span>
          ))}
        </span>
        <span className="row-sub">
          {dateText ? <span>{dateText}</span> : null}
          {line.movedFrom ? <span> · moved from {formatWithWeekday(line.movedFrom)}</span> : null}
          {paidOn ? <span>{paidOn}</span> : null}
          {line.note ? <span> · {line.note}</span> : null}
        </span>
      </span>
      <span className={`row-amount ${facts.confirmed ? 'is-confirmed' : 'is-expected'}`}>
        <span className={`amount${facts.struck ? ' struck' : ''}`}>
          {facts.confirmed ? <CheckIcon /> : null}
          {formatCents(line.amountCents)}
        </span>
        <span className="caption">{facts.caption}</span>
      </span>
    </>
  );

  const rowClass = `row tone-${facts.tone}`;
  if (!facts.actionable) {
    return (
      <li className="row-item">
        <div className={`${rowClass} row-static`}>{body}</div>
      </li>
    );
  }
  return (
    <li className="row-item">
      <SwipeRow enabled={facts.pending} actionLabel={facts.kind === 'paycheck' ? 'Mark received' : 'Mark paid'} onCommit={() => onSwipe(line)}>
        <button type="button" className={rowClass} aria-label={label} onClick={() => onOpen(line)}>
          {body}
        </button>
      </SwipeRow>
    </li>
  );
}

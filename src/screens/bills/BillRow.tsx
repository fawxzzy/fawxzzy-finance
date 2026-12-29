// One row of the Bills list: tap the row to edit, tap the dots for pause / resume / delete.
import { formatCents, formatShort, formatWithWeekday } from '../../domain';
import { Link } from '../../shell/router';
import { BillBadge } from '../../ui/BillIcon';
import { BILL_TYPE_LABEL, type ListItem } from './model';

function nextText(item: ListItem): string {
  if (item.state === 'paused') return item.pausedReason ? `Paused: ${item.pausedReason}` : 'Paused';
  if (item.state === 'ended') return item.endedOn ? `Ended ${formatShort(item.endedOn)}` : 'Ended';
  if (item.nextDate) return `${item.kind === 'paycheck' ? 'Next payday' : 'Next due'} ${item.estimate ? '~' : ''}${formatWithWeekday(item.nextDate)}`;
  return item.kind === 'paycheck' ? 'No payday set' : 'No date set';
}

export function typeText(item: ListItem): string {
  return item.type === 'paycheck' ? 'Paycheck' : BILL_TYPE_LABEL[item.type];
}

export function BillRow({ item, onMore }: { item: ListItem; onMore: (item: ListItem) => void }) {
  const muted = item.state !== 'active';
  const sub = [typeText(item), item.repeatText, item.category && item.kind === 'bill' ? item.category : '', item.accountName].filter(Boolean).join(' · ');
  return (
    <li className={`bl-item${muted ? ' is-muted' : ''}`}>
      <Link to={`/bills/${item.id}`} className="bl-link" aria-label={`Edit ${item.name}. ${typeText(item)}, ${formatCents(item.amountCents)}. ${nextText(item)}.`}>
        {item.look ? <BillBadge bill={item.look} /> : null}
        <span className="row-main">
          <span className="row-name">
            {item.name}
            {item.state === 'paused' ? <span className="tag tag-amber">Paused</span> : null}
            {item.state === 'ended' ? <span className="tag">Ended</span> : null}
          </span>
          <span className="row-sub">{sub}</span>
          <span className="row-sub">{nextText(item)}</span>
          {item.notes ? <span className="row-sub bl-notes">{item.notes}</span> : null}
          {item.state === 'paused' ? <span className="row-sub">Not counted in any total.</span> : null}
        </span>
        <span className={`row-amount bl-amount${item.kind === 'paycheck' ? ' is-income' : ''}`}>
          <span className="amount">{formatCents(item.amountCents)}</span>
        </span>
      </Link>
      <button type="button" className="btn btn-icon bl-more" aria-label={`More for ${item.name}`} aria-haspopup="dialog" onClick={() => onMore(item)}>
        <svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" focusable="false">
          <circle cx="5" cy="12" r="2" />
          <circle cx="12" cy="12" r="2" />
          <circle cx="19" cy="12" r="2" />
        </svg>
      </button>
    </li>
  );
}

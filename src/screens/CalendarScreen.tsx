// Calendar: a month grid. Each day shows a dot in each bill's colour, paydays marked with a diamond and a
// "$", paid bills dimmed. Tap a day to see its bills and mark them with the same flow as the Cycle screen.
import { useEffect, useMemo, useState } from 'react';
import { startOfMonth, type IsoDate } from '../domain';
import { useFinanceState, useFinanceStore } from '../shell/FinanceProvider';
import { ChevronLeftIcon, ChevronRightIcon } from '../ui/icons';
import { Notice } from '../ui/Notice';
import { LineRow } from './cycle/LineRow';
import { lineLook } from './cycle/lineLook';
import { useMarkFlow } from './cycle/useMarkFlow';
import { buildMonthGrid, dayDetail, GRID_HEADERS, lineColor, longDate, monthTitle, shiftMonth, type DayCell } from './calendar/month';
import { BootScreen } from '../ui/BootScreen';
import './calendar/calendar.css';

function Dots({ cell }: { cell: DayCell }) {
  if (cell.dots.length === 0) return <span className="cal-dots" aria-hidden="true" />;
  return (
    <span className="cal-dots" aria-hidden="true">
      {cell.dots.map((dot) => (
        <span
          key={dot.key}
          className={`cal-dot cal-dot-${dot.kind} is-${dot.state}${dot.late ? ' is-late' : ''}`}
          style={{ ['--dot' as string]: dot.color }}
        />
      ))}
      {cell.extra > 0 ? <span className="cal-more">+{cell.extra}</span> : null}
    </span>
  );
}

export function CalendarScreen() {
  const store = useFinanceStore();
  const { data, today, status, notice } = useFinanceState();
  const mark = useMarkFlow();
  // null = follow today's month (so a date jump in test mode moves the grid with it).
  const [shown, setShown] = useState<IsoDate | null>(null);
  const [picked, setPicked] = useState<IsoDate | null>(null);

  // A message left over from this screen should not greet the next one.
  useEffect(() => () => store.dismissNotice(), [store]);

  const month = shown ?? startOfMonth(today);
  const grid = useMemo(() => buildMonthGrid(data, month, today), [data, month, today]);
  const selected = picked ?? (startOfMonth(today) === grid.monthStart ? today : null);
  const detail = useMemo(() => (selected ? dayDetail(data, selected, today) : null), [data, selected, today]);

  if (status === 'loading') return <BootScreen variant="inline" text="Opening your bills…" />;

  const step = (n: number) => {
    setShown(shiftMonth(month, n));
    setPicked(null);
  };
  const isThisMonth = startOfMonth(today) === grid.monthStart;
  const nothingAtAll = data.bills.length === 0 && data.paychecks.length === 0;

  return (
    <div className="calendar-screen">
      <section className="cal-nav" aria-label="Month">
        <button type="button" className="btn btn-icon" aria-label="Previous month" onClick={() => step(-1)}>
          <ChevronLeftIcon />
        </button>
        <h2 className="cal-title" aria-live="polite">
          {monthTitle(month)}
        </h2>
        <button type="button" className="btn btn-icon" aria-label="Next month" onClick={() => step(1)}>
          <ChevronRightIcon />
        </button>
      </section>
      {isThisMonth ? null : (
        <button
          type="button"
          className="btn btn-quiet cal-today"
          onClick={() => {
            setShown(null);
            setPicked(null);
          }}
        >
          Back to this month
        </button>
      )}

      <table className="cal-grid" aria-label={`${monthTitle(month)}, one button per day`}>
        <thead>
          <tr>
            {GRID_HEADERS.map((header) => (
              <th key={header.long} scope="col" abbr={header.long}>
                {header.short}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {grid.weeks.map((week) => (
            <tr key={week[0]?.date}>
              {week.map((cell) => {
                const allPaid = cell.billCount > 0 && cell.paidCount === cell.billCount;
                const classes = ['cal-day', cell.inMonth ? '' : 'is-outside', cell.isToday ? 'is-today' : '', cell.date === selected ? 'is-selected' : '', cell.isPayday ? 'is-payday' : '', allPaid ? 'is-allpaid' : '']
                  .filter(Boolean)
                  .join(' ');
                return (
                  <td key={cell.date}>
                    <button
                      type="button"
                      className={classes}
                      aria-label={cell.label}
                      aria-pressed={cell.date === selected}
                      aria-current={cell.isToday ? 'date' : undefined}
                      onClick={() => setPicked(cell.date)}
                    >
                      <span className="cal-num">{cell.day}</span>
                      {cell.isPayday ? (
                        <span className="cal-payday" aria-hidden="true">
                          $
                        </span>
                      ) : null}
                      <Dots cell={cell} />
                    </button>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>

      <ul className="cal-key" aria-label="How to read the calendar">
        <li>
          <span className="cal-dot cal-dot-bill is-open" style={{ ['--dot' as string]: 'var(--cal-blue)' }} aria-hidden="true" /> A bill, in its own colour
        </li>
        <li>
          <span className="cal-dot cal-dot-bill is-paid" style={{ ['--dot' as string]: 'var(--cal-blue)' }} aria-hidden="true" /> Paid, dimmed
        </li>
        <li>
          <span className="cal-payday" aria-hidden="true">
            $
          </span>{' '}
          Payday
        </li>
      </ul>

      {notice ? <Notice notice={notice} onDismiss={store.dismissNotice} /> : null}

      {nothingAtAll ? (
        <p className="group-empty">Add a paycheck and your bills on the Bills tab and they show up here.</p>
      ) : detail && selected ? (
        <section className="group cal-detail" aria-labelledby="cal-detail-title">
          <h2 id="cal-detail-title" className="group-title">
            {longDate(selected)}
          </h2>
          {detail.paychecks.length === 0 && detail.bills.length === 0 ? (
            <p className="group-empty">Nothing is due on this day.</p>
          ) : (
            <>
              <p className="group-note">Swipe a row or tap it to mark it paid.</p>
              <ul className="rows">
                {[...detail.paychecks, ...detail.bills].map((line) => (
                  <LineRow
                    key={line.key}
                    line={line}
                    record={mark.recordOf(line)}
                    onOpen={mark.onOpen}
                    onSwipe={mark.onSwipe}
                    accent={lineColor(data, line)}
                    look={lineLook(data, line)}
                  />
                ))}
              </ul>
            </>
          )}
        </section>
      ) : (
        <p className="group-empty">Tap a day to see its bills and mark them.</p>
      )}
      {mark.sheet}
    </div>
  );
}

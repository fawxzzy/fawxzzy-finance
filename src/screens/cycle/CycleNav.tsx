import { formatCents, type BillsDueByNextPay, type Cycle } from '../../domain';
import { ChevronLeftIcon, ChevronRightIcon } from '../../ui/icons';
import { cycleTiming, cycleTitle } from './describe';

export function CycleNav({
  cycle,
  today,
  billsDue,
  onStep,
  onToday,
}: {
  cycle: Cycle;
  today: string;
  billsDue: BillsDueByNextPay | null;
  onStep: (direction: 1 | -1) => void;
  onToday: () => void;
}) {
  const timing = cycleTiming(cycle, today);
  const timingText = timing === 'current' ? 'This cycle' : timing === 'past' ? 'Earlier cycle' : 'Later cycle';
  return (
    <section className="cycle-nav" aria-label="Pay cycle">
      <div className="cycle-nav-bar">
        <button type="button" className="btn btn-icon" aria-label="Previous cycle" onClick={() => onStep(-1)}>
          <ChevronLeftIcon />
        </button>
        <div className="cycle-nav-title" aria-live="polite">
          <span className="cycle-range">{cycleTitle(cycle)}</span>
          <span className="cycle-timing">{cycle.isMonthFallback ? `${timingText} · ${cycle.label}` : timingText}</span>
        </div>
        <button type="button" className="btn btn-icon" aria-label="Next cycle" onClick={() => onStep(1)}>
          <ChevronRightIcon />
        </button>
      </div>
      {timing !== 'current' ? (
        <button type="button" className="btn btn-quiet cycle-today" onClick={onToday}>
          Back to this cycle
        </button>
      ) : null}
      {billsDue ? (
        <p className="main-number">
          <span className="main-number-label">Bills due by next pay</span>
          <span className="main-number-value">{formatCents(billsDue.totalCents)}</span>
        </p>
      ) : null}
    </section>
  );
}

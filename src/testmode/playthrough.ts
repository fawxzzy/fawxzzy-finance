// The scripted playthrough: drives the same store the screens use, on made-up sample data, and
// reports each step as pass or fail. Headless by design (no DOM needed); `window.__finance.playthrough()`
// runs it in a real browser and a vitest test runs it in CI.
import { computeCycle, cycleContaining, formatCents, type CycleLine, type IsoDate } from '../domain';
import type { FinanceStore } from '../shell/store';

export interface PlaythroughStep {
  name: string;
  ok: boolean;
  detail: string;
}

export interface PlaythroughReport {
  ok: boolean;
  steps: PlaythroughStep[];
}

/** A Monday: the sample's Friday payday is three days earlier, so the cycle is 2027-01-15 to 2027-01-28. */
export const PLAYTHROUGH_START: IsoDate = '2027-01-18';

function view(store: FinanceStore) {
  const { data, today, viewDate } = store.getState();
  const cycle = cycleContaining(data, viewDate ?? today);
  return { cycle, result: computeCycle(data, cycle, today) };
}

const find = (lines: readonly CycleLine[], name: string) => lines.find((line) => line.name === name);

export async function runPlaythrough(store: FinanceStore): Promise<PlaythroughReport> {
  const steps: PlaythroughStep[] = [];
  const check = (name: string, ok: boolean, detail: string) => steps.push({ name, ok, detail });

  store.setToday(PLAYTHROUGH_START);
  await store.loadSample('basic');
  let { cycle, result } = view(store);
  check('sample loads and the cycle is Jan 15 to Jan 28', cycle.start === '2027-01-15' && cycle.end === '2027-01-29', `${cycle.start}..${cycle.end}`);
  check('left over matches the worked example ($475.00)', result.leftOverCents === 47500, formatCents(result.leftOverCents));
  check('the paid-in-the-past bill is Cleared', find(result.cleared, 'Sample Rent')?.confirmed === true, `cleared: ${result.cleared.map((l) => l.name).join(', ')}`);
  check('upcoming bills are Expected, not paid', find(result.due, 'Sample Car Payment')?.status === 'Expected', `due: ${result.due.map((l) => l.name).join(', ')}`);

  store.setToday('2027-01-26');
  ({ result } = view(store));
  const lateCar = find(result.due, 'Sample Car Payment');
  check('a passed date is Unconfirmed and never assumed paid', lateCar?.status === 'Unconfirmed' && !find(result.cleared, 'Sample Car Payment'), `car: ${lateCar?.status}`);

  const car = lateCar?.key ?? '';
  await store.markDone(car, { amountCents: 35000, date: '2027-01-21' });
  ({ result } = view(store));
  check('marking paid moves it to Cleared with the amount paid', find(result.cleared, 'Sample Car Payment')?.amountCents === 35000, formatCents(find(result.cleared, 'Sample Car Payment')?.amountCents ?? 0));

  const phone = find(result.due, 'Sample Phone')?.key ?? '';
  const before = result.leftOverCents;
  await store.markDone(phone, { amountCents: 6500, date: '2027-01-22' });
  ({ result } = view(store));
  check('a different amount paid changes left over by the difference', result.leftOverCents === before - 500, `${formatCents(before)} -> ${formatCents(result.leftOverCents)}`);

  const streaming = find(result.due, 'Sample Streaming')?.key ?? '';
  const beforeSkip = result.leftOverCents;
  await store.skip(streaming);
  ({ result } = view(store));
  check('skipping drops it from the total', result.leftOverCents === beforeSkip + 1500 && find(result.due, 'Sample Streaming')?.status === 'Skipped', formatCents(result.leftOverCents));

  await store.unmark(phone);
  ({ result } = view(store));
  check('undo returns the bill to Unconfirmed', find(result.due, 'Sample Phone')?.status === 'Unconfirmed', String(find(result.due, 'Sample Phone')?.status));

  store.goToToday();
  const current = view(store).cycle;
  store.stepCycle(1);
  const next = view(store).cycle;
  store.stepCycle(-1);
  store.stepCycle(-1);
  const previous = view(store).cycle;
  check('cycles step next and previous without gaps', next.start === current.end && previous.end === current.start, `${previous.start} | ${current.start} | ${next.start}`);

  store.goToToday();
  check('back to this cycle', view(store).cycle.start === current.start, current.start);

  return { ok: steps.every((step) => step.ok), steps };
}

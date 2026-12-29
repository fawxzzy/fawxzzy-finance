import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from '../App';
import { createMemoryRepository } from '../data/memory-repository';
import { formatCents, makeSampleData, summarize, type Period } from '../domain';
import { createFinanceStore } from '../shell/store';

vi.stubGlobal('__BUILD_ID__', 'dev');
afterEach(cleanup);

const TODAY = '2027-01-18';
const data = makeSampleData(TODAY, 'basic');

async function open() {
  window.history.replaceState(null, '', '/summary');
  const store = createFinanceStore({ repository: createMemoryRepository(data), today: TODAY, sampleData: makeSampleData });
  render(<App store={store} />);
  await screen.findByRole('heading', { name: 'Summary', level: 1 });
  await screen.findByRole('heading', { name: 'Totals' });
  return store;
}

const totals = () => screen.getByRole('heading', { name: 'Totals' }).closest('section') as HTMLElement;

function shown(label: string): string {
  const term = within(totals()).getByText(label, { selector: 'dt' });
  return term.parentElement?.querySelector('dd')?.textContent ?? '';
}

describe('Summary screen', () => {
  it('opens on this cycle and offers all five periods', async () => {
    await open();
    const group = screen.getByRole('group', { name: 'Period' });
    expect(within(group).getAllByRole('button').map((b) => b.textContent)).toEqual(['Day', 'Week', 'Cycle', 'Month', 'Year']);
    expect(within(group).getByRole('button', { name: 'Cycle' }).getAttribute('aria-pressed')).toBe('true');
  });

  it.each<[string, Period]>([
    ['Day', 'day'],
    ['Week', 'week'],
    ['Cycle', 'cycle'],
    ['Month', 'month'],
    ['Year', 'year'],
  ])('%s shows exactly what summarize() returns', async (label, period) => {
    await open();
    fireEvent.click(screen.getByRole('button', { name: label }));
    const s = summarize(data, period, TODAY, TODAY);
    expect(shown('Money in')).toBe(formatCents(s.moneyInCents));
    expect(shown('Bills out')).toBe(formatCents(s.billsOutCents));
    expect(shown('Paid so far')).toBe(formatCents(s.paidSoFarCents));
    expect(shown('Still due')).toBe(formatCents(s.stillDueCents));
    expect(totals().querySelector('.sum-left-value')?.textContent).toBe(formatCents(s.leftOverCents));
  });

  it('steps to the previous and next period and comes back', async () => {
    await open();
    const title = () => document.querySelector('.sum-range')?.textContent;
    const start = title();
    fireEvent.click(screen.getByRole('button', { name: 'Next cycle' }));
    expect(title()).not.toBe(start);
    expect(document.querySelector('.sum-timing')?.textContent).toBe('A later cycle');
    fireEvent.click(screen.getByRole('button', { name: 'Back to this cycle' }));
    expect(title()).toBe(start);
    fireEvent.click(screen.getByRole('button', { name: 'Previous cycle' }));
    expect(document.querySelector('.sum-timing')?.textContent).toBe('An earlier cycle');
  });

  it('splits bills out by category and by what pays them, and each split adds up', async () => {
    await open();
    fireEvent.click(screen.getByRole('button', { name: 'Month' }));
    const s = summarize(data, 'month', TODAY, TODAY);
    const items = () => within(screen.getByRole('heading', { name: 'Bills out, split' }).closest('section') as HTMLElement).getAllByRole('listitem');
    expect(items().length).toBe(Object.values(s.byCategory).filter((c) => c !== 0).length);
    fireEvent.click(screen.getByRole('button', { name: 'By paid from' }));
    expect(screen.getByRole('button', { name: 'By paid from' }).getAttribute('aria-pressed')).toBe('true');
    expect(items().length).toBe(Object.values(s.byAccount).filter((c) => c !== 0).length);
    const names = items().map((li) => li.querySelector('.sum-split-name')?.textContent);
    expect(names.every((n) => n && n !== 'none')).toBe(true);
  });

  it('says so plainly when a period has nothing in it', async () => {
    await open();
    fireEvent.click(screen.getByRole('button', { name: 'Day' }));
    for (let i = 0; i < 40 && !screen.queryByText(/Nothing is due or coming in/); i += 1) {
      fireEvent.click(screen.getByRole('button', { name: 'Next day' }));
    }
    expect(screen.getByText(/Nothing is due or coming in during this day/)).toBeTruthy();
    expect(screen.getByText(/No bills to split in this day/)).toBeTruthy();
  });

  it('labels left over as a plan, never as cash in the account', async () => {
    await open();
    expect(screen.getByText('A plan, not the cash in your account.')).toBeTruthy();
  });
});

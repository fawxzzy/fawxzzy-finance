import { describe, expect, it } from 'vitest';
import * as domain from '../index';

describe('domain barrel', () => {
  it('exports the public functions of every module', () => {
    const expected = [
      'addDays',
      'formatCents',
      'occurrencesBetween',
      'shiftPayday',
      'billOccurrences',
      'paycheckOccurrences',
      'cycleContaining',
      'computeCycle',
      'billsDueByNextPay',
      'summarize',
      'monthlyBlock',
      'paycheckSplit',
      'projectAccounts',
      'estimatePayoff',
      'dueReminders',
      'makeSampleData',
    ];
    for (const name of expected) expect(typeof (domain as Record<string, unknown>)[name]).toBe('function');
  });

  it('runs end to end from sample data to a cycle result', () => {
    const today = '2026-12-29';
    const data = domain.makeSampleData(today);
    const cycle = domain.cycleContaining(data, today);
    expect(domain.computeCycle(data, cycle, today).cycle).toEqual(cycle);
    expect(domain.formatCents(domain.billsDueByNextPay(data, today).totalCents)).toMatch(/^\$[\d,]+\.\d{2}$/);
  });
});

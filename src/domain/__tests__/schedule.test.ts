import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { addDays, diffDays } from '../dates';
import { billScheduledDates, firstStart, jsonbTextLength, MAX_SCHEDULE_BYTES, occurrencesBetween, paycheckScheduledDates, ruleOn, validateSchedule, withBillStarts } from '../schedule';
import type { Paycheck, Schedule } from '../types';

const monthly = (anchor: string, extra: Partial<Schedule> = {}): Schedule => ({ repeats: 'monthly', anchor, ...extra });

describe('occurrencesBetween: weekly and biweekly', () => {
  it('steps weekly from the anchor weekday', () => {
    const dates = occurrencesBetween({ repeats: 'weekly', anchor: '2027-01-15' }, '2027-01-01', '2027-02-05');
    expect(dates).toEqual(['2027-01-01', '2027-01-08', '2027-01-15', '2027-01-22', '2027-01-29', '2027-02-05']);
  });

  it('steps biweekly in both directions from the anchor', () => {
    const dates = occurrencesBetween({ repeats: 'biweekly', anchor: '2027-01-15' }, '2026-12-01', '2027-02-28');
    expect(dates).toEqual(['2026-12-04', '2026-12-18', '2027-01-01', '2027-01-15', '2027-01-29', '2027-02-12', '2027-02-26']);
  });

  it('stays on the 14-day grid years before the anchor', () => {
    const anchor = '2027-01-15';
    const dates = occurrencesBetween({ repeats: 'biweekly', anchor }, '2019-03-01', '2019-03-31');
    expect(dates.length).toBeGreaterThanOrEqual(2);
    for (const date of dates) {
      expect(Math.abs(diffDays(anchor, date)) % 14).toBe(0);
      expect(date >= '2019-03-01' && date <= '2019-03-31').toBe(true);
    }
    expect(addDays(dates[0] as string, 14)).toBe(dates[1]);
  });

  it('stays on the 14-day grid years after the anchor', () => {
    const anchor = '2027-01-15';
    const dates = occurrencesBetween({ repeats: 'biweekly', anchor }, '2036-07-01', '2036-07-31');
    expect(dates.length).toBeGreaterThanOrEqual(2);
    for (const date of dates) expect(diffDays(date, anchor) % 14).toBe(0);
  });

  it('includes both window edges', () => {
    const dates = occurrencesBetween({ repeats: 'biweekly', anchor: '2027-01-15' }, '2027-01-15', '2027-01-29');
    expect(dates).toEqual(['2027-01-15', '2027-01-29']);
  });
});

describe('occurrencesBetween: monthly', () => {
  it('uses dayOfMonth, defaulting to the anchor day', () => {
    expect(occurrencesBetween(monthly('2027-01-17'), '2027-01-01', '2027-03-31')).toEqual([
      '2027-01-17',
      '2027-02-17',
      '2027-03-17',
    ]);
    expect(occurrencesBetween(monthly('2027-01-17', { dayOfMonth: 5 }), '2027-01-01', '2027-02-28')).toEqual([
      '2027-01-05',
      '2027-02-05',
    ]);
  });

  it('clamps day 31 to the last day of shorter months', () => {
    expect(occurrencesBetween(monthly('2027-01-31'), '2027-01-01', '2027-06-30')).toEqual([
      '2027-01-31',
      '2027-02-28',
      '2027-03-31',
      '2027-04-30',
      '2027-05-31',
      '2027-06-30',
    ]);
  });

  it('clamps to Feb 29 in a leap year and Feb 28 otherwise', () => {
    expect(occurrencesBetween(monthly('2028-01-30'), '2028-02-01', '2028-02-29')).toEqual(['2028-02-29']);
    expect(occurrencesBetween(monthly('2027-01-30'), '2027-02-01', '2027-02-28')).toEqual(['2027-02-28']);
  });

  it('crosses year boundaries in both directions', () => {
    expect(occurrencesBetween(monthly('2027-01-10'), '2025-11-01', '2026-02-28')).toEqual([
      '2025-11-10',
      '2025-12-10',
      '2026-01-10',
      '2026-02-10',
    ]);
  });
});

describe('occurrencesBetween: semimonthly', () => {
  it('defaults to the 1st and 15th', () => {
    expect(occurrencesBetween({ repeats: 'semimonthly', anchor: '2027-01-01' }, '2027-01-01', '2027-02-28')).toEqual([
      '2027-01-01',
      '2027-01-15',
      '2027-02-01',
      '2027-02-15',
    ]);
  });

  it('clamps the second day in February and does not duplicate when both clamp to one date', () => {
    const schedule: Schedule = { repeats: 'semimonthly', anchor: '2027-01-15', dayOfMonth: 15, secondDayOfMonth: 31 };
    expect(occurrencesBetween(schedule, '2027-02-01', '2027-02-28')).toEqual(['2027-02-15', '2027-02-28']);
    const both: Schedule = { repeats: 'semimonthly', anchor: '2027-01-30', dayOfMonth: 30, secondDayOfMonth: 31 };
    expect(occurrencesBetween(both, '2027-02-01', '2027-02-28')).toEqual(['2027-02-28']);
  });
});

describe('occurrencesBetween: every_n_months', () => {
  const quarterly: Schedule = { repeats: 'every_n_months', anchor: '2027-01-31', everyMonths: 3 };

  it('steps from the anchor month and clamps', () => {
    expect(occurrencesBetween(quarterly, '2027-01-01', '2028-01-31')).toEqual([
      '2027-01-31',
      '2027-04-30',
      '2027-07-31',
      '2027-10-31',
      '2028-01-31',
    ]);
  });

  it('works before the anchor month', () => {
    expect(occurrencesBetween({ ...quarterly }, '2026-09-01', '2026-12-31')).toEqual(['2026-10-31']);
  });

  it('treats a missing or zero N as monthly', () => {
    expect(
      occurrencesBetween({ repeats: 'every_n_months', anchor: '2027-01-10' }, '2027-01-01', '2027-02-28'),
    ).toEqual(['2027-01-10', '2027-02-10']);
    expect(
      occurrencesBetween({ repeats: 'every_n_months', anchor: '2027-01-10', everyMonths: 0 }, '2027-01-01', '2027-02-28'),
    ).toEqual(['2027-01-10', '2027-02-10']);
  });
});

describe('occurrencesBetween: yearly, one_time, daily', () => {
  it('yearly lands on the anchor month and day', () => {
    expect(occurrencesBetween({ repeats: 'yearly', anchor: '2026-03-14' }, '2026-01-01', '2028-12-31')).toEqual([
      '2026-03-14',
      '2027-03-14',
      '2028-03-14',
    ]);
  });

  it('yearly Feb 29 becomes Feb 28 in non-leap years', () => {
    expect(occurrencesBetween({ repeats: 'yearly', anchor: '2028-02-29' }, '2027-01-01', '2032-12-31')).toEqual([
      '2027-02-28',
      '2028-02-29',
      '2029-02-28',
      '2030-02-28',
      '2031-02-28',
      '2032-02-29',
    ]);
  });

  it('one_time lands only on its anchor', () => {
    const schedule: Schedule = { repeats: 'one_time', anchor: '2027-05-05' };
    expect(occurrencesBetween(schedule, '2027-05-01', '2027-05-31')).toEqual(['2027-05-05']);
    expect(occurrencesBetween(schedule, '2027-05-06', '2027-05-31')).toEqual([]);
    expect(occurrencesBetween(schedule, '2027-04-01', '2027-05-04')).toEqual([]);
  });

  it('daily lands on every day from start or anchor', () => {
    expect(occurrencesBetween({ repeats: 'daily', anchor: '2027-01-03' }, '2027-01-01', '2027-01-05')).toEqual([
      '2027-01-03',
      '2027-01-04',
      '2027-01-05',
    ]);
    expect(
      occurrencesBetween({ repeats: 'daily', anchor: '2027-01-03', start: '2027-01-04' }, '2027-01-01', '2027-01-05'),
    ).toEqual(['2027-01-04', '2027-01-05']);
  });
});

describe('occurrencesBetween: bounds', () => {
  it('honours start and end inclusively', () => {
    const schedule = monthly('2027-01-10', { start: '2027-02-10', end: '2027-04-10' });
    expect(occurrencesBetween(schedule, '2026-01-01', '2028-01-01')).toEqual(['2027-02-10', '2027-03-10', '2027-04-10']);
  });

  it('returns nothing for an empty or inverted window', () => {
    expect(occurrencesBetween(monthly('2027-01-10'), '2027-02-01', '2027-01-01')).toEqual([]);
    expect(occurrencesBetween(monthly('2027-01-10', { end: '2026-12-31' }), '2027-01-01', '2027-03-01')).toEqual([]);
  });

  it('rejects an absurdly large window', () => {
    expect(() => occurrencesBetween(monthly('2027-01-10'), '1000-01-01', '9000-01-01')).toThrow(RangeError);
  });
});

describe('contract and irregular', () => {
  const contract: Schedule<'contract'> = { repeats: 'contract', anchor: '2027-01-08', start: '2027-01-08', end: '2027-02-05' };

  it('contract repeats on its interval until the required end date', () => {
    expect(occurrencesBetween(contract, '2027-01-01', '2027-03-31', 'weekly')).toEqual([
      '2027-01-08',
      '2027-01-15',
      '2027-01-22',
      '2027-01-29',
      '2027-02-05',
    ]);
    expect(occurrencesBetween(contract, '2027-01-01', '2027-03-31', 'biweekly')).toEqual([
      '2027-01-08',
      '2027-01-22',
      '2027-02-05',
    ]);
    expect(occurrencesBetween({ ...contract, end: '2027-04-08' }, '2027-01-01', '2027-05-31', 'monthly')).toEqual([
      '2027-01-08',
      '2027-02-08',
      '2027-03-08',
      '2027-04-08',
    ]);
  });

  it('contract without an end date or interval generates nothing', () => {
    expect(occurrencesBetween({ repeats: 'contract', anchor: '2027-01-08' }, '2027-01-01', '2027-03-31', 'weekly')).toEqual(
      [],
    );
    expect(occurrencesBetween(contract, '2027-01-01', '2027-03-31')).toEqual([]);
  });

  it('irregular generates nothing', () => {
    expect(occurrencesBetween({ repeats: 'irregular', anchor: '2027-01-08' }, '2027-01-01', '2027-03-31')).toEqual([]);
  });

  it('an unknown repeat value generates nothing', () => {
    expect(occurrencesBetween({ repeats: 'fortnightly', anchor: '2027-01-08' }, '2027-01-01', '2027-03-31')).toEqual([]);
  });

  it('paycheckScheduledDates passes the contract interval through', () => {
    const paycheck: Paycheck = {
      id: 'c',
      name: 'Test contract',
      amountCents: 100000,
      schedule: contract,
      holidayRule: 'before',
      contractInterval: 'biweekly',
    };
    expect(paycheckScheduledDates(paycheck, '2027-01-01', '2027-03-31')).toEqual(['2027-01-08', '2027-01-22', '2027-02-05']);
    expect(paycheckScheduledDates({ ...paycheck, contractInterval: undefined }, '2027-01-01', '2027-03-31')).toEqual([]);
  });
});

describe('validateSchedule', () => {
  it('accepts a normal schedule', () => {
    expect(validateSchedule(monthly('2027-01-10'))).toEqual([]);
  });

  it('reports bad dates, inverted bounds and bad days', () => {
    expect(validateSchedule(monthly('2027-13-40'))).toEqual(['Anchor date is not a valid date.']);
    expect(validateSchedule(monthly('2027-01-10', { start: 'nope', end: '2027-02-30' }))).toEqual([
      'Start date is not a valid date.',
      'End date is not a valid date.',
    ]);
    expect(validateSchedule(monthly('2027-01-10', { start: '2027-03-01', end: '2027-02-01' }))).toEqual([
      'Start date is after the end date.',
    ]);
    expect(validateSchedule(monthly('2027-01-10', { dayOfMonth: 0 }))).toEqual(['Day of month must be 1 to 31.']);
    expect(validateSchedule(monthly('2027-01-10', { secondDayOfMonth: 32 }))).toEqual(['Day of month must be 1 to 31.']);
    expect(validateSchedule(monthly('2027-01-10', { dayOfMonth: 1.5 }))).toEqual(['Day of month must be 1 to 31.']);
  });

  it('requires N for every_n_months', () => {
    expect(validateSchedule({ repeats: 'every_n_months', anchor: '2027-01-10' })).toEqual([
      'Every N months needs N of 1 or more.',
    ]);
    expect(validateSchedule({ repeats: 'every_n_months', anchor: '2027-01-10', everyMonths: 0 })).toEqual([
      'Every N months needs N of 1 or more.',
    ]);
    expect(validateSchedule({ repeats: 'every_n_months', anchor: '2027-01-10', everyMonths: 2 })).toEqual([]);
  });

  it('requires an end date and interval for a contract', () => {
    expect(validateSchedule({ repeats: 'contract', anchor: '2027-01-10' })).toEqual([
      'A contract needs an end date.',
      'A contract needs a pay interval.',
    ]);
    expect(validateSchedule({ repeats: 'contract', anchor: '2027-01-10', end: '2027-06-01' }, 'weekly')).toEqual([]);
  });
});

describe('a changed schedule keeps its earlier rule (Schedule.previous)', () => {
  const earlier = { repeats: 'monthly', anchor: '2026-09-17', dayOfMonth: 17, start: '2026-09-17', end: '2027-02-16' };
  const changed = { repeats: 'monthly', anchor: '2027-02-18', dayOfMonth: 18, start: '2027-02-18', previous: earlier };

  it('takes dates before start from the earlier rule and from start on from the new one, with nothing in between', () => {
    expect(occurrencesBetween(changed, '2026-08-01', '2027-04-30')).toEqual([
      '2026-09-17', '2026-10-17', '2026-11-17', '2026-12-17', '2027-01-17', '2027-02-18', '2027-03-18', '2027-04-18',
    ]);
    expect(occurrencesBetween(changed, '2027-01-18', '2027-02-17')).toEqual([]);
    expect(occurrencesBetween(changed, '2027-03-01', '2027-03-31')).toEqual(['2027-03-18']);
    expect(occurrencesBetween(changed, '2026-10-01', '2026-10-31')).toEqual(['2026-10-17']);
  });

  it('chains: each earlier rule keeps its own window', () => {
    const twice = { repeats: 'weekly', anchor: '2027-03-01', start: '2027-03-01', previous: changed };
    expect(occurrencesBetween(twice, '2027-01-01', '2027-03-08')).toEqual(['2027-01-17', '2027-02-18', '2027-03-01', '2027-03-08']);
  });

  it('a previous without a start is ignored, and validation names it', () => {
    const noStart = { repeats: 'monthly', anchor: '2027-02-18', previous: earlier };
    expect(occurrencesBetween(noStart, '2026-10-01', '2026-10-31')).toEqual(['2026-10-18']);
    expect(validateSchedule(noStart)).toEqual(['A changed schedule needs the date it changed on.']);
    expect(validateSchedule(changed)).toEqual([]);
    expect(validateSchedule({ ...changed, previous: { ...earlier, dayOfMonth: 40 } })).toEqual(['Day of month must be 1 to 31.']);
    // A contract earlier rule is checked with the same pay interval its dates are generated with.
    const contractEarlier = { repeats: 'contract', anchor: '2026-11-06', start: '2026-11-06', end: '2027-01-31' };
    expect(validateSchedule({ ...changed, previous: contractEarlier }, 'biweekly')).toEqual([]);
  });
});

describe('changed-schedule readers (review round 4)', () => {
  const stored = { repeats: 'yearly', anchor: '2026-06-01' } as const;
  const moved: Schedule = { repeats: 'yearly', anchor: '2027-07-01', start: '2027-07-01', previous: { ...stored, end: '2027-05-31' } };

  it('ruleOn: the newest rule from its start on, the one it replaced before', () => {
    expect(ruleOn(moved, '2027-07-01')).toBe(moved);
    expect(ruleOn(moved, '2027-06-30')).toBe(moved.previous);
    expect(ruleOn(monthly('2027-01-10'), '2020-01-01').anchor).toBe('2027-01-10');
  });

  it('firstStart: the start of the first rule, not the restart day', () => {
    expect(firstStart(moved)).toBeUndefined();
    expect(firstStart({ ...moved, previous: { ...stored, start: '2026-05-01', end: '2027-05-31' } })).toBe('2026-05-01');
    expect(firstStart(monthly('2027-01-10', { start: '2027-02-01' }))).toBe('2027-02-01');
  });

  it('withBillStarts: a bill has no dates before its start or anchor, at every level', () => {
    expect(withBillStarts(moved)).toStrictEqual({ ...moved, previous: { ...stored, start: '2026-06-01', end: '2027-05-31' } });
    expect(billScheduledDates(moved, '2025-01-01', '2028-12-31')).toEqual(['2026-06-01', '2027-07-01', '2028-07-01']);
  });

  it('jsonbTextLength counts the schedule as Postgres prints jsonb, and the limit matches the database check', () => {
    expect(jsonbTextLength({ repeats: 'monthly', anchor: '2027-01-10', dayOfMonth: 10 })).toBe('{"anchor": "2027-01-10", "repeats": "monthly", "dayOfMonth": 10}'.length);
    expect(jsonbTextLength({ a: [1, 2], b: { c: true }, d: undefined })).toBe('{"a": [1, 2], "b": {"c": true}}'.length);
    const dir = 'supabase/migrations';
    const schemaFile = readdirSync(dir).find((name) => name.endsWith('_finance_schema.sql'));
    expect(schemaFile).toBeDefined();
    const migration = readFileSync(`${dir}/${schemaFile}`, 'utf8');
    expect(migration).toContain(`schedule jsonb not null check (jsonb_typeof(schedule) = 'object' and octet_length(schedule::text) <= ${MAX_SCHEDULE_BYTES})`);
    const huge: Schedule = { ...monthly('2027-01-10'), start: '2027-01-10', previous: { ...monthly('2026-01-10'), end: `${'x'.repeat(4000)}` } };
    expect(validateSchedule(huge)).toContain('This has been changed too many times to save another change. Add it again as a new item instead.');
  });
});

import { describe, expect, it } from 'vitest';
import { occurrenceId } from '../domain';
import { clearedRecord, doneRecord, parseOccurrenceId, skippedRecord } from './records';

const ref = { kind: 'bill', templateId: 'sample-rent', scheduledDate: '2027-01-17' } as const;

describe('occurrence ids', () => {
  it('parses what occurrenceId builds, including ids with colons', () => {
    expect(parseOccurrenceId(occurrenceId('bill', 'sample-rent', '2027-01-17'))).toEqual(ref);
    expect(parseOccurrenceId('paycheck:a:b:2027-01-15')).toEqual({ kind: 'paycheck', templateId: 'a:b', scheduledDate: '2027-01-15' });
  });
  it('rejects things that are not occurrence ids', () => {
    for (const bad of ['spend:x', 'reserve:a:2027-01-01', 'bill:2027-01-01', 'bill:x:2027-1-1', '']) {
      expect(parseOccurrenceId(bad)).toBeNull();
    }
  });
});

describe('record builders', () => {
  it('marks a bill paid and a paycheck received with the real amount and date', () => {
    expect(doneRecord(ref, undefined, { amountCents: 91000, date: '2027-01-18' })).toEqual({
      id: 'bill:sample-rent:2027-01-17',
      kind: 'bill',
      templateId: 'sample-rent',
      scheduledDate: '2027-01-17',
      status: 'paid',
      actualAmountCents: 91000,
      actualDate: '2027-01-18',
    });
    expect(doneRecord({ ...ref, kind: 'paycheck' }, undefined, { amountCents: 1, date: '2027-01-15' }).status).toBe('received');
  });
  it('keeps overrides when marking and when undoing', () => {
    const existing = { ...doneRecord(ref, undefined, { amountCents: 5, date: '2027-01-18' }), overrideAmountCents: 80000, note: 'n' };
    const marked = doneRecord(ref, existing, { amountCents: 6, date: '2027-01-19' });
    expect(marked.overrideAmountCents).toBe(80000);
    expect(clearedRecord(marked)).toEqual({ ...marked, status: null, actualAmountCents: undefined, actualDate: undefined });
  });
  it('undo deletes a record that held only the mark, and skip drops the actuals', () => {
    const paid = doneRecord(ref, undefined, { amountCents: 5, date: '2027-01-18' });
    expect(clearedRecord(paid)).toBeNull();
    const skipped = skippedRecord(ref, paid);
    expect(skipped.status).toBe('skipped');
    expect('actualAmountCents' in skipped).toBe(false);
    expect(clearedRecord({ ...paid, manual: true })).toBeNull();
  });
});

import { describe, expect, it } from 'vitest';
import { localToday } from './clock';
import { centsToInput, parseMoneyInput } from './money-input';
import { matchPath } from './router';
import { findRoute } from './routes';

describe('money input', () => {
  it('parses plain amounts to integer cents', () => {
    expect(parseMoneyInput('900')).toBe(90000);
    expect(parseMoneyInput('900.5')).toBe(90050);
    expect(parseMoneyInput('$1,234.56')).toBe(123456);
    expect(parseMoneyInput('0.07')).toBe(7);
    expect(parseMoneyInput('12.')).toBe(1200);
    expect(parseMoneyInput(' 5.00 ')).toBe(500);
  });
  it('rejects anything else', () => {
    for (const bad of ['', 'abc', '-5', '1.234', '1e3', '12,34,5x', '.', '1 000000000000']) expect(parseMoneyInput(bad)).toBeNull();
  });
  it('formats cents for editing and round-trips', () => {
    expect(centsToInput(90000)).toBe('900.00');
    expect(centsToInput(7)).toBe('0.07');
    expect(centsToInput(-1250)).toBe('-12.50');
    expect(parseMoneyInput(centsToInput(123456))).toBe(123456);
  });
});

describe('router and routes', () => {
  it('matches static and param paths', () => {
    expect(matchPath('/bills', '/bills')).toEqual({ params: {} });
    expect(matchPath('/bills/:id', '/bills/abc%20d')).toEqual({ params: { id: 'abc d' } });
    expect(matchPath('/bills', '/bills/x')).toBeNull();
    expect(matchPath('/', '/')).toEqual({ params: {} });
  });
  it('finds each tab and the add/edit routes, and nothing else', () => {
    expect(findRoute('/')?.title).toBe('Cycle');
    for (const path of ['/calendar', '/summary', '/bills', '/settings']) expect(findRoute(path)?.tab).toBe(path);
    expect(findRoute('/bills/new')?.tab).toBe('/bills');
    expect(findRoute('/bills/42')?.tab).toBe('/bills');
    expect(findRoute('/nope')).toBeNull();
  });
});

describe('clock', () => {
  it('formats the local calendar date', () => {
    expect(localToday(new Date(2027, 0, 5, 23, 59))).toBe('2027-01-05');
    expect(localToday(new Date(2027, 11, 31, 0, 0))).toBe('2027-12-31');
  });
});

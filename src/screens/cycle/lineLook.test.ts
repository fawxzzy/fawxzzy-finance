import { describe, expect, it } from 'vitest';
import { makeSampleData, type CycleLine } from '../../domain';
import { ACCENT, lineLook } from './lineLook';

const data = makeSampleData('2027-01-18', 'busy');
const line = (key: string, templateId?: string): CycleLine => ({
  key,
  name: 'x',
  amountCents: 100,
  countedCents: 100,
  confirmed: false,
  ...(templateId ? { templateId } : {}),
});

describe('lineLook', () => {
  it('finds the paycheck, set-aside and bill behind a row from its key', () => {
    const [bill] = data.bills;
    const [paycheck] = data.paychecks;
    const [setAside] = data.setAsides;
    if (!bill || !paycheck || !setAside) throw new Error('sample has all three');
    const styled = {
      ...data,
      bills: [{ ...bill, icon: 'home', color: 'blue' }],
      paychecks: [{ ...paycheck, icon: 'bolt' }],
      setAsides: [{ ...setAside, color: 'teal' }],
    };
    expect(lineLook(styled, line(`bill:${bill.id}:2027-01-20`, bill.id))).toEqual({ id: bill.id, icon: 'home', color: 'blue' });
    expect(lineLook(styled, line(`reserve:${bill.id}:2027-01-15`))).toMatchObject({ id: bill.id, icon: 'home' });
    expect(lineLook(styled, line(`paycheck:${paycheck.id}:2027-01-22`, paycheck.id))).toEqual({ id: paycheck.id, icon: 'bolt', fallback: ACCENT });
    expect(lineLook(styled, line(`setaside:${setAside.id}:2027-01-22`, setAside.id))).toEqual({ id: setAside.id, color: 'teal', fallback: ACCENT });
  });
  it('gives nothing for spending, a removed record or an unknown key', () => {
    expect(lineLook(data, line('spend:abc'))).toBeUndefined();
    expect(lineLook(data, line('setaside:gone:2027-01-22', 'gone'))).toBeUndefined();
    expect(lineLook(data, line('weird'))).toBeUndefined();
  });
});

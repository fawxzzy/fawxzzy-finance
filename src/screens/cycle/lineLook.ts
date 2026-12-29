// The icon and colour to draw beside a Cycle / Calendar row. A row's key says what it came from
// ("bill:<id>:<date>", "paycheck:<id>:<date>", "setaside:<id>:<date>", "reserve:<billId>:<date>"); the
// record is looked up and its own icon and colour returned. Rows with no record (spending) get nothing.
import { lookOf, type CycleLine, type FinanceData, type Styled } from '../../domain';

/** Paychecks and set-asides without a colour of their own use the app accent; a bill picks one from its id. */
export const ACCENT = 'rgb(var(--fx-accent))';

export function lineLook(data: FinanceData, line: CycleLine): (Styled & { fallback?: string }) | undefined {
  const id = line.templateId ?? line.key.split(':')[1];
  if (id === undefined) return undefined;
  const prefix = line.key.split(':')[0];
  if (prefix === 'bill' || prefix === 'reserve') {
    const bill = data.bills.find((candidate) => candidate.id === id);
    return bill ? lookOf(bill) : undefined;
  }
  if (prefix === 'paycheck') {
    const paycheck = data.paychecks.find((candidate) => candidate.id === id);
    return paycheck ? lookOf(paycheck, ACCENT) : undefined;
  }
  if (prefix === 'setaside') {
    const setAside = data.setAsides.find((candidate) => candidate.id === id);
    return setAside ? lookOf(setAside, ACCENT) : undefined;
  }
  return undefined;
}

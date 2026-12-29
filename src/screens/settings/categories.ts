// Categories: the names a bill can be filed under. Stored in Settings.categories; until the person edits
// the list, the built-in names from the spec are used. Pure helpers, no screen code.
import type { Bill, FinanceData } from '../../domain';

export const DEFAULT_CATEGORIES: readonly string[] = ['Housing', 'Car', 'Loans', 'Subscriptions', 'Utilities', 'Other'];
export const MAX_CATEGORY_LENGTH = 30;
/** Far more than anyone files bills under, and small enough that Settings always fits an account's 16000-byte settings column. */
export const MAX_CATEGORIES = 60;

const sameName = (a: string, b: string): boolean => a.trim().toLowerCase() === b.trim().toLowerCase();

/**
 * The categories on offer: the stored list (or the built-in one), plus any name a bill already uses that is
 * missing from it, so nothing a bill carries ever drops out of a picker or a filter.
 */
export function categoryList(data: Pick<FinanceData, 'settings' | 'bills'>): string[] {
  const list = [...(data.settings.categories ?? DEFAULT_CATEGORIES)];
  for (const bill of data.bills) {
    const name = bill.category?.trim();
    if (name && !list.some((known) => sameName(known, name))) list.push(name);
  }
  return list;
}

/** How many bills use a category (paused and ended ones included: they still carry it). */
export function categoryUsage(bills: readonly Bill[], name: string): number {
  return bills.filter((bill) => bill.category !== undefined && sameName(bill.category, name)).length;
}

export type CategoryCheck = { ok: true; name: string } | { ok: false; problem: string };

/** Checks a typed name against the current list (`except` is the name being renamed, which may keep its own spelling). */
export function checkCategoryName(input: string, list: readonly string[], except?: string): CategoryCheck {
  const name = input.trim().replace(/\s+/g, ' ');
  if (name === '') return { ok: false, problem: 'Type a name for the category.' };
  if (name.length > MAX_CATEGORY_LENGTH) return { ok: false, problem: `Keep it to ${MAX_CATEGORY_LENGTH} letters or fewer.` };
  if (except === undefined && list.length >= MAX_CATEGORIES) return { ok: false, problem: `You already have ${MAX_CATEGORIES} categories, which is the most there is room for. Remove one you do not use first.` };
  const clash = list.find((known) => sameName(known, name) && (except === undefined || !sameName(known, except)));
  if (clash) return { ok: false, problem: `You already have a category called ${clash}.` };
  return { ok: true, name };
}

/** The bills that carry `from`, changed to carry `to` (what a rename has to save). */
export function billsRenamed(bills: readonly Bill[], from: string, to: string): Bill[] {
  return bills.filter((bill) => bill.category !== undefined && sameName(bill.category, from)).map((bill) => ({ ...bill, category: to }));
}

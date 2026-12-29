// Data export: everything on this device as one JSON file the person downloads. No account numbers:
// accounts carry only a nickname, a type and at most the last four digits, and the export re-checks that.
import { isValidLast4, type FinanceData, type IsoDate } from '../../domain';

export const EXPORT_FORMAT = 'fawxzzy-finance-export';
export const EXPORT_VERSION = 1;

export interface ExportFile {
  format: typeof EXPORT_FORMAT;
  version: typeof EXPORT_VERSION;
  /** The local calendar date the file was made on. */
  exportedOn: IsoDate;
  data: FinanceData;
}

/** A copy of the data safe to hand over: a `last4` that is not 1 to 4 digits is dropped, never written out. */
export function exportData(data: FinanceData, today: IsoDate): ExportFile {
  const copy = JSON.parse(JSON.stringify(data)) as FinanceData;
  copy.accounts = copy.accounts.map((account) => {
    if (account.last4 === undefined || isValidLast4(account.last4)) return account;
    const { last4: _dropped, ...rest } = account;
    return rest;
  });
  return { format: EXPORT_FORMAT, version: EXPORT_VERSION, exportedOn: today, data: copy };
}

export const exportFilename = (today: IsoDate): string => `fawxzzy-finance-${today}.json`;

export function exportText(data: FinanceData, today: IsoDate): string {
  return `${JSON.stringify(exportData(data, today), null, 2)}\n`;
}

/** Starts a browser download of the export. Returns false when the browser would not (no Blob or no URL). */
export function downloadExport(data: FinanceData, today: IsoDate): boolean {
  if (typeof Blob === 'undefined' || typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') return false;
  const url = URL.createObjectURL(new Blob([exportText(data, today)], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = exportFilename(today);
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  return true;
}

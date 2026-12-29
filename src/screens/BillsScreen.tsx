// Bills: every bill and paycheck in one list, with search, filters and sort. Add, edit, pause and delete start here.
import { useMemo, useState } from 'react';
import type { Bill } from '../domain';
import { Link } from '../shell/router';
import { useFinanceState, useFinanceStore } from '../shell/FinanceProvider';
import { Notice } from '../ui/Notice';
import { BillRow } from './bills/BillRow';
import { FilterSheet } from './bills/FilterSheet';
import { RowSheet, type RowActions } from './bills/RowSheet';
import { DEFAULT_QUERY, SORT_LABEL, activeFilterCount, applyQuery, buildItems, usedCategories, type ListItem, type ListQuery, type SortKey } from './bills/model';
import { BootScreen } from '../ui/BootScreen';
import './bills/bills.css';

export function BillsScreen() {
  const store = useFinanceStore();
  const { data, today, status, notice } = useFinanceState();
  const [query, setQuery] = useState<ListQuery>(DEFAULT_QUERY);
  const [filtering, setFiltering] = useState(false);
  const [open, setOpen] = useState<ListItem | null>(null);

  const items = useMemo(() => buildItems(data, today), [data, today]);
  const shown = useMemo(() => applyQuery(items, query), [items, query]);
  const filters = activeFilterCount(query);

  const actions: RowActions = {
    async pause(item, reason) {
      const bill = data.bills.find((candidate) => candidate.id === item.id);
      if (!bill) return false;
      const ok = await store.upsert('bills', { ...bill, paused: true, pausedReason: reason });
      if (ok) store.showNotice('info', `${item.name} paused (${reason}). It is left out of every total.`);
      return ok;
    },
    async resume(item) {
      const bill = data.bills.find((candidate) => candidate.id === item.id);
      if (!bill) return false;
      const { paused: _paused, pausedReason: _reason, ...rest } = bill;
      const ok = await store.upsert('bills', rest as Bill);
      if (ok) store.showNotice('info', `${item.name} resumed. It counts in the totals again.`);
      return ok;
    },
    async remove(item) {
      const collection = item.kind === 'bill' ? 'bills' : 'paychecks';
      const ok = await store.remove(collection, item.id);
      if (ok) {
        // The paid and skipped marks belong to the template; they go with it.
        for (const record of data.records.filter((candidate) => candidate.templateId === item.id && candidate.kind === item.kind)) {
          await store.remove('records', record.id);
        }
        store.showNotice('info', `${item.name} deleted.`);
      }
      return ok;
    },
  };

  if (status === 'loading') return <BootScreen variant="inline" text="Opening your bills…" />;

  const isEmpty = items.length === 0;

  return (
    <div className="bl">
      <div className="bl-head">
        <h2 className="group-title bl-title">Bills and paychecks</h2>
        <Link to="/bills/new" className="btn btn-primary bl-add">
          Add
        </Link>
      </div>
      {notice ? <Notice notice={notice} onDismiss={store.dismissNotice} /> : null}
      {isEmpty ? (
        <div className="first-run">
          <h2 className="group-title">Nothing here yet</h2>
          <p>Add your paycheck and your bills. You can pause, change or delete them any time.</p>
          <Link to="/bills/new" className="btn btn-primary">
            Add your first one
          </Link>
        </div>
      ) : (
        <>
          <div className="bl-tools">
            <label className="bl-search">
              <span className="bl-sr">Search bills and paychecks</span>
              <input
                className="input"
                type="search"
                placeholder="Search name, category, account"
                value={query.search}
                autoComplete="off"
                enterKeyHint="search"
                onChange={(event) => setQuery((current) => ({ ...current, search: event.target.value }))}
              />
            </label>
            <div className="bl-controls">
              <label className="bl-sort">
                <span className="bl-sr">Sort by</span>
                <select className="input" value={query.sort} onChange={(event) => setQuery((current) => ({ ...current, sort: event.target.value as SortKey }))}>
                  {(Object.keys(SORT_LABEL) as SortKey[]).map((key) => (
                    <option key={key} value={key}>
                      Sort: {SORT_LABEL[key]}
                    </option>
                  ))}
                </select>
              </label>
              <button type="button" className="btn" aria-haspopup="dialog" onClick={() => setFiltering(true)}>
                Filters{filters > 0 ? ` (${filters})` : ''}
              </button>
            </div>
          </div>
          <p className="bl-count" role="status" aria-live="polite">
            {shown.length === items.length ? `${items.length} in all` : `Showing ${shown.length} of ${items.length}`}
            {filters > 0 || query.search.trim() !== '' ? (
              <button type="button" className="btn btn-quiet bl-clear" onClick={() => setQuery((current) => ({ ...DEFAULT_QUERY, sort: current.sort }))}>
                Clear search and filters
              </button>
            ) : null}
          </p>
          {shown.length === 0 ? (
            <p className="group-empty">Nothing matches. Try fewer words or clear the filters.</p>
          ) : (
            <ul className="bl-list">
              {shown.map((item) => (
                <BillRow key={item.key} item={item} onMore={setOpen} />
              ))}
            </ul>
          )}
        </>
      )}
      {filtering ? (
        <FilterSheet
          query={query}
          categories={usedCategories(items)}
          accounts={data.accounts}
          onChange={(patch) => setQuery((current) => ({ ...current, ...patch }))}
          onClear={() => setQuery((current) => ({ ...DEFAULT_QUERY, search: current.search, sort: current.sort }))}
          onClose={() => setFiltering(false)}
        />
      ) : null}
      {open ? <RowSheet key={open.key} item={open} actions={actions} onClose={() => setOpen(null)} /> : null}
    </div>
  );
}

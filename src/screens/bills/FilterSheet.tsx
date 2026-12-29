// Filters in a bottom sheet: type, category, paid from, active or ended. Changes apply as you pick.
import type { Account } from '../../domain';
import { Sheet } from '../../ui/Sheet';
import { BILL_TYPES, BILL_TYPE_LABEL, activeFilterCount, type ListQuery } from './model';

export function FilterSheet({
  query,
  categories,
  accounts,
  onChange,
  onClear,
  onClose,
}: {
  query: ListQuery;
  categories: string[];
  accounts: Account[];
  onChange: (query: ListQuery) => void;
  onClear: () => void;
  onClose: () => void;
}) {
  return (
    <Sheet title="Filter the list" onClose={onClose}>
      <label className="field">
        <span className="field-label">Type</span>
        <select className="input" value={query.type} onChange={(event) => onChange({ ...query, type: event.target.value as ListQuery['type'] })}>
          <option value="all">All types</option>
          {BILL_TYPES.map((type) => (
            <option key={type} value={type}>
              {BILL_TYPE_LABEL[type]}
            </option>
          ))}
          <option value="paycheck">Paycheck</option>
        </select>
      </label>
      <label className="field">
        <span className="field-label">Category</span>
        <select className="input" value={query.category} onChange={(event) => onChange({ ...query, category: event.target.value })}>
          <option value="all">All categories</option>
          {categories.map((category) => (
            <option key={category} value={category}>
              {category}
            </option>
          ))}
        </select>
      </label>
      <label className="field">
        <span className="field-label">Paid from</span>
        <select className="input" value={query.account} onChange={(event) => onChange({ ...query, account: event.target.value })}>
          <option value="all">Any account</option>
          <option value="none">No account</option>
          {accounts.map((account) => (
            <option key={account.id} value={account.id}>
              {account.last4 ? `${account.nickname} (ends in ${account.last4})` : account.nickname}
            </option>
          ))}
        </select>
      </label>
      <label className="field">
        <span className="field-label">Active or ended</span>
        <select className="input" value={query.state} onChange={(event) => onChange({ ...query, state: event.target.value as ListQuery['state'] })}>
          <option value="all">All</option>
          <option value="active">Active</option>
          <option value="ended">Ended</option>
          <option value="paused">Paused</option>
        </select>
      </label>
      <div className="sheet-buttons">
        <button type="button" className="btn btn-primary" onClick={onClose}>
          Show the list
        </button>
        <button type="button" className="btn" onClick={onClear} disabled={activeFilterCount(query) === 0}>
          Clear filters
        </button>
      </div>
    </Sheet>
  );
}

import { Calendar, X } from './Mark';
import { DateRange, DateRangePreset, getDateRangePreset } from '../ledger/engine';

interface DateRangeFilterProps {
  range: DateRange;
  onChange: (next: DateRange) => void;
  anchorDate: string;
  idPrefix: string;
}

const PRESETS: Array<{ key: DateRangePreset; label: string }> = [
  { key: 'all', label: 'All' },
  { key: 'today', label: 'Today' },
  { key: '7d', label: '7D' },
  { key: '30d', label: '30D' },
  { key: 'month', label: 'This Month' },
];

export function DateRangeFilter({
  range,
  onChange,
  anchorDate,
  idPrefix,
}: DateRangeFilterProps) {
  const hasFilter = Boolean(range.from || range.to);
  const inverted = Boolean(range.from && range.to && range.from > range.to);

  const activePreset: DateRangePreset | null = (() => {
    for (const p of PRESETS) {
      const candidate = getDateRangePreset(p.key, anchorDate);
      if (candidate.from === range.from && candidate.to === range.to) {
        return p.key;
      }
    }
    return null;
  })();

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2.5">
        <div
          role="group"
          aria-label="Date range presets"
          className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg overflow-x-auto"
        >
          {PRESETS.map((p) => {
            const active = activePreset === p.key;
            return (
              <button
                key={p.key}
                type="button"
                onClick={() => onChange(getDateRangePreset(p.key, anchorDate))}
                className={`min-h-[30px] px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  active ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {p.label}
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <div className="flex items-center gap-1.5">
            <Calendar className="w-3.5 h-3.5 text-slate-400 shrink-0" aria-hidden="true" />
            <label htmlFor={`${idPrefix}-from`} className="text-slate-500 font-medium">
              From
            </label>
            <input
              id={`${idPrefix}-from`}
              type="date"
              value={range.from}
              onChange={(e) => onChange({ ...range, from: e.target.value })}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-mono text-slate-900 focus:border-signal-accent focus:outline-none"
            />
          </div>
          <div className="flex items-center gap-1.5">
            <label htmlFor={`${idPrefix}-to`} className="text-slate-500 font-medium">
              To
            </label>
            <input
              id={`${idPrefix}-to`}
              type="date"
              value={range.to}
              onChange={(e) => onChange({ ...range, to: e.target.value })}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-mono text-slate-900 focus:border-signal-accent focus:outline-none"
            />
          </div>
          {hasFilter && (
            <button
              type="button"
              onClick={() => onChange({ from: '', to: '' })}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-slate-50 text-xs font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100 cursor-pointer"
              aria-label="Clear date filter"
            >
              <X className="w-3 h-3" />
              Clear
            </button>
          )}
        </div>
      </div>

      {inverted && (
        <p role="alert" className="text-xs font-medium text-red-700">
          Start date is after end date. Adjust the range to display entries.
        </p>
      )}
    </div>
  );
}

import { ArrowDown, ArrowUp } from 'lucide-react';

export interface SortState<K extends string> {
  key: K;
  dir: 'asc' | 'desc';
}

export function SortHeader<K extends string>({
  label,
  sortKey,
  sort,
  onSort,
  align = 'right',
}: {
  label: string;
  sortKey: K;
  sort: SortState<K>;
  onSort: (next: SortState<K>) => void;
  align?: 'left' | 'right';
}) {
  const active = sort.key === sortKey;
  const Arrow = sort.dir === 'asc' ? ArrowUp : ArrowDown;
  return (
    <th className={align} aria-sort={active ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none'}>
      {/* Largest first is what a numeric column is usually sorted for. */}
      <button
        type="button"
        className="sort-btn"
        onClick={() => onSort({ key: sortKey, dir: active ? (sort.dir === 'asc' ? 'desc' : 'asc') : align === 'left' ? 'asc' : 'desc' })}
      >
        {label}
        {active && <Arrow size={13} aria-hidden="true" />}
      </button>
    </th>
  );
}

// Missing values sort last in both directions.
export function compareValues(a: string | number | null | undefined, b: string | number | null | undefined, dir: 'asc' | 'desc'): number {
  const aMissing = a === null || a === undefined;
  const bMissing = b === null || b === undefined;
  if (aMissing || bMissing) return Number(aMissing) - Number(bMissing);
  const cmp = typeof a === 'number' && typeof b === 'number' ? a - b : String(a).localeCompare(String(b), 'zh-Hant', { numeric: true });
  return dir === 'asc' ? cmp : -cmp;
}

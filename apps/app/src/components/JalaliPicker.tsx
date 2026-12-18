import { MONTHS, fa } from '../lib/jalali';

const sel = 'h-[52px] min-w-0 rounded-2xl border border-input shadow-sm focus-visible:ring-2 focus-visible:ring-primary/30 border-input bg-card px-3 text-base';

/** Jalali date picker: year, month (Persian names), day. */
export function JalaliPicker({ value, onChange, years }: { value: [number, number, number]; onChange: (v: [number, number, number]) => void; years: number[] }) {
  const [y, m, d] = value;
  const maxDay = m <= 6 ? 31 : m <= 11 ? 30 : 30;
  return (
    <div className="grid grid-cols-[1fr_1.4fr_1fr] gap-2">
      <select aria-label="روز" className={sel} value={d} onChange={e => onChange([y, m, Number(e.target.value)])}>
        {Array.from({ length: maxDay }, (_, i) => i + 1).map(n => (
          <option key={n} value={n}>
            {fa(n)}
          </option>
        ))}
      </select>
      <select aria-label="ماه" className={sel} value={m} onChange={e => onChange([y, Number(e.target.value), Math.min(d, Number(e.target.value) <= 6 ? 31 : 30)])}>
        {MONTHS.map((n, i) => (
          <option key={n} value={i + 1}>
            {n}
          </option>
        ))}
      </select>
      <select aria-label="سال" className={sel} value={y} onChange={e => onChange([Number(e.target.value), m, d])}>
        {years.map(n => (
          <option key={n} value={n}>
            {fa(n)}
          </option>
        ))}
      </select>
    </div>
  );
}

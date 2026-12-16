import { jalaliToIso, normDigits } from './jalali';

/** "1405/06/31", "۱۴۰۵-۰۶", "2027/03/15", "03/2027" → ISO date, or '' when unreadable. Month-only means end of month. */
export function toIsoDate(raw?: string | null): string {
  const s = normDigits(String(raw ?? '')).trim();
  const n = s.split(/[^0-9]+/).filter(Boolean).map(Number);
  if (n.length < 2) return '';
  let [y, m, d] = n;
  if (n.length === 2) {
    if (n[0] < 13) [m, y] = n; // MM/YYYY
    d = 0;
  } else if (n[2] > 31) [d, m, y] = n; // DD/MM/YYYY
  if (y < 100) y += y > 70 ? 1300 : 2000;
  if (m < 1 || m > 12) return '';
  if (y < 1700) {
    if (!d) d = m <= 6 ? 31 : m < 12 ? 30 : 29;
    return jalaliToIso(y, m, d) ?? jalaliToIso(y, m, 29) ?? '';
  }
  if (!d) d = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCMonth() === m - 1 ? dt.toISOString().slice(0, 10) : '';
}

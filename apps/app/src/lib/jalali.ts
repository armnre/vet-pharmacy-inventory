export const MONTHS = ['فروردین', 'اردیبهشت', 'خرداد', 'تیر', 'مرداد', 'شهریور', 'مهر', 'آبان', 'آذر', 'دی', 'بهمن', 'اسفند'];

/** Converts Persian/Arabic digits to Latin and trims. */
export const normDigits = (s: string) =>
  String(s)
    .replace(/[۰-۹]/g, d => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
    .replace(/[٠-٩]/g, d => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .trim();

/** Latin digits → Persian digits. */
export const fa = (v: string | number | null | undefined) =>
  String(v ?? '').replace(/\d/g, d => '۰۱۲۳۴۵۶۷۸۹'[Number(d)]);

export function j2g(jy: number, jm: number, jd: number): [number, number, number] {
  jy += 1595;
  let d = -355668 + 365 * jy + ~~(jy / 33) * 8 + ~~(((jy % 33) + 3) / 4) + jd + (jm < 7 ? (jm - 1) * 31 : (jm - 7) * 30 + 186);
  let g = 400 * ~~(d / 146097);
  d %= 146097;
  if (d > 36524) {
    g += 100 * ~~(--d / 36524);
    d %= 36524;
    if (d >= 365) d++;
  }
  g += 4 * ~~(d / 1461);
  d %= 1461;
  if (d > 365) {
    g += ~~((d - 1) / 365);
    d = (d - 1) % 365;
  }
  let gd = d + 1;
  const s = [0, 31, (g % 4 === 0 && g % 100 !== 0) || g % 400 === 0 ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  let m = 0;
  for (m = 0; m < 13 && gd > s[m]; m++) gd -= s[m];
  return [g, m, gd];
}

const pad = (n: number) => String(n).padStart(2, '0');

function jalaliParts(date: Date, timeZone = 'Asia/Tehran') {
  const o: Record<string, string> = {};
  new Intl.DateTimeFormat('en-u-ca-persian-nu-latn', { timeZone, year: 'numeric', month: 'numeric', day: 'numeric' })
    .formatToParts(date)
    .forEach(p => (o[p.type] = p.value));
  return [Number(o.year || o.relatedYear), Number(o.month), Number(o.day)] as [number, number, number];
}

/** Today in the Jalali calendar (Tehran time). */
export const jalaliToday = () => jalaliParts(new Date());

/** Any instant → Jalali [y, m, d] in Tehran (for the date-range filters). */
export const dateToJalali = (d: Date | number = new Date()) => jalaliParts(typeof d === 'number' ? new Date(d) : d);

/** Jalali y/m/d → ISO date (YYYY-MM-DD), or null if the day doesn't exist. */
export function jalaliToIso(y: number, m: number, d: number): string | null {
  const [gy, gm, gd] = j2g(y, m, d);
  const iso = `${gy}-${pad(gm)}-${pad(gd)}`;
  const back = jalaliParts(new Date(`${iso}T12:00:00Z`), 'UTC');
  return back[0] === y && back[1] === m && back[2] === d ? iso : null;
}

/** ISO date (YYYY-MM-DD) → "۱۴۰۶/۰۳/۱۰". */
export function isoToJalali(iso?: string | null) {
  if (!iso) return '—';
  const [y, m, d] = jalaliParts(new Date(`${iso.slice(0, 10)}T12:00:00Z`), 'UTC');
  return fa(`${y}/${pad(m)}/${pad(d)}`);
}

/** ISO timestamp → Jalali date + time in Tehran. */
export function dateTimeFa(ts?: string | null) {
  if (!ts) return '—';
  return new Intl.DateTimeFormat('fa-IR-u-ca-persian', {
    timeZone: 'Asia/Tehran',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(ts));
}

/** Today's ISO date in Tehran. */
export const todayIso = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Tehran' }).format(new Date());

/** Tehran's ISO date n days from today. */
export function isoPlusDays(n: number) {
  const t = Date.parse(`${todayIso()}T00:00:00Z`) + Math.round(n) * 864e5;
  return new Date(t).toISOString().slice(0, 10);
}

/** Days from today (Tehran) until the given ISO date. */
export function daysUntil(iso?: string | null) {
  if (!iso) return 99999;
  const a = Date.parse(`${iso.slice(0, 10)}T00:00:00Z`);
  const b = Date.parse(`${todayIso()}T00:00:00Z`);
  return Math.round((a - b) / 864e5);
}

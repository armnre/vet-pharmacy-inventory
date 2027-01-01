import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { CalendarDays, Download, Plus, Printer } from 'lucide-react';
import { Button } from '@project/components/ui/button';
import { getAttendanceReport } from '../../lib/attendance.functions';
import { JALALI_DAYS, durationFa } from '../../lib/attendance';
import { MONTHS, fa, isoToJalali, jalaliToday, jalaliToIso } from '../../lib/jalali';
import { exportXlsxMulti } from '../../lib/excel';
import { JalaliPicker } from '../JalaliPicker';
import { Card, EmptyState, ErrorState, LoadingSkeleton, SectionTitle } from '../ds';
import { Tag } from '../ui-bits';
import { selCls, type AdminData, type DayRow, type GroupRow, type ReportData, type ReportRow } from './types';
import type { ManualPreset } from './ManualAttendanceDialog';

const STATE_NAMES: Record<DayRow['state'], string> = {
  present: 'حاضر',
  late: 'با تأخیر',
  absent: 'غیبت',
  open: 'حاضر (بدون خروج)',
  holiday: 'تعطیل',
  off: 'غیرکاری',
};

const STATE_TONE: Record<DayRow['state'], 'ok' | 'warn' | 'bad' | 'muted' | 'info'> = {
  present: 'ok',
  late: 'warn',
  absent: 'bad',
  open: 'info',
  holiday: 'muted',
  off: 'muted',
};

const th = 'whitespace-nowrap px-3 py-2 text-right text-xs font-semibold text-muted-foreground';
const td = 'whitespace-nowrap px-3 py-2.5 text-sm';
const num = 'text-center tabular-nums';

function GroupTable({ title, rows }: { title: string; rows: GroupRow[] }) {
  return (
    <div>
      <SectionTitle title={title} />
      {rows.length === 0 ? (
        <p className="text-caption text-muted-foreground">داده‌ای برای مقایسه نیست.</p>
      ) : (
        <div role="region" aria-label={title} tabIndex={0} className="overflow-x-auto rounded-2xl border bg-card print:overflow-visible">
          <table className="w-full min-w-[640px] border-collapse text-sm print:min-w-0">
            <thead className="bg-muted/50">
              <tr>
                <th className={th}>گروه</th>
                <th className={`${th} ${num}`}>نفر</th>
                <th className={`${th} ${num}`}>روز حاضر</th>
                <th className={`${th} ${num}`}>غیبت</th>
                <th className={`${th} ${num}`}>کارکرد</th>
                <th className={`${th} ${num}`}>روز تأخیر</th>
                <th className={`${th} ${num}`}>روز ترک زودتر</th>
                <th className={`${th} ${num}`}>بدون خروج</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(g => (
                <tr key={g.key} className="border-t">
                  <td className={`${td} font-semibold`}>{g.label}</td>
                  <td className={`${td} ${num}`}>{fa(g.people)}</td>
                  <td className={`${td} ${num}`}>{fa(g.daysPresent)}</td>
                  <td className={`${td} ${num}`}>{g.daysAbsent ? <span className="font-semibold text-destructive">{fa(g.daysAbsent)}</span> : fa(0)}</td>
                  <td className={`${td} ${num}`}>{durationFa(g.totalMin)}</td>
                  <td className={`${td} ${num}`}>{g.lateDays ? fa(g.lateDays) : '—'}</td>
                  <td className={`${td} ${num}`}>{g.earlyDays ? fa(g.earlyDays) : '—'}</td>
                  <td className={`${td} ${num}`}>{g.noCheckoutDays ? fa(g.noCheckoutDays) : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function Totals({ rows }: { rows: ReportRow[] }) {
  const totals = rows.reduce(
    (a, r) => ({
      present: a.present + r.summary.daysPresent,
      absent: a.absent + r.summary.daysAbsent,
      min: a.min + r.summary.totalMin,
      lateDays: a.lateDays + r.summary.lateDays,
      earlyDays: a.earlyDays + r.summary.earlyDays,
      noCheckout: a.noCheckout + r.summary.noCheckoutDays,
    }),
    { present: 0, absent: 0, min: 0, lateDays: 0, earlyDays: 0, noCheckout: 0 },
  );
  const items: { label: string; value: string; tone?: 'warn' | 'bad' }[] = [
    { label: 'افراد', value: fa(rows.length) },
    { label: 'مجموع کارکرد', value: durationFa(totals.min) },
    { label: 'روزهای حاضر', value: fa(totals.present) },
    { label: 'غیبت', value: fa(totals.absent), tone: totals.absent ? 'bad' : undefined },
    { label: 'روز تأخیر', value: fa(totals.lateDays), tone: totals.lateDays ? 'warn' : undefined },
    { label: 'بدون ثبت خروج', value: fa(totals.noCheckout), tone: totals.noCheckout ? 'warn' : undefined },
  ];
  return (
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
      {items.map(i => (
        <div key={i.label} className="rounded-2xl border bg-card p-3">
          <b className={`block text-base font-extrabold tabular-nums ${i.tone === 'bad' ? 'text-destructive' : i.tone === 'warn' ? 'text-warning' : 'text-foreground'}`}>{i.value}</b>
          <span className="mt-0.5 block text-caption text-muted-foreground">{i.label}</span>
        </div>
      ))}
    </div>
  );
}

function buildXlsx(rep: ReportData, fromIso: string, toIso: string) {
  const sheets: { name: string; columns: string[]; rows: (string | number)[][] }[] = [
    {
      name: 'برگهٔ کارکرد',
      columns: ['نام', 'نقش', 'محل', 'شیفت', 'روز حاضر', 'غیبت', 'غیرکاری', 'تعطیل', 'کارکرد (دقیقه)', 'روز تأخیر', 'دقیقه تأخیر', 'روز ترک زودتر', 'دقیقه ترک زودتر', 'بدون ثبت خروج'],
      rows: rep.rows.map(r => [
        r.staffName,
        r.roleTitle,
        r.locationName,
        r.shiftName,
        r.summary.daysPresent,
        r.summary.daysAbsent,
        r.summary.daysOff,
        r.summary.daysHoliday,
        r.summary.totalMin,
        r.summary.lateDays,
        r.summary.lateMin,
        r.summary.earlyDays,
        r.summary.earlyMin,
        r.summary.noCheckoutDays,
      ]),
    },
    {
      name: 'مقایسهٔ محل‌ها',
      columns: ['محل', 'تعداد نفر', 'روز حاضر', 'غیبت', 'کارکرد (دقیقه)', 'روز تأخیر', 'روز ترک زودتر', 'بدون ثبت خروج'],
      rows: rep.byLocation.map(g => [g.label, g.people, g.daysPresent, g.daysAbsent, g.totalMin, g.lateDays, g.earlyDays, g.noCheckoutDays]),
    },
    {
      name: 'مقایسهٔ نقش‌ها',
      columns: ['نقش', 'تعداد نفر', 'روز حاضر', 'غیبت', 'کارکرد (دقیقه)', 'روز تأخیر', 'روز ترک زودتر', 'بدون ثبت خروج'],
      rows: rep.byRole.map(g => [g.label, g.people, g.daysPresent, g.daysAbsent, g.totalMin, g.lateDays, g.earlyDays, g.noCheckoutDays]),
    },
  ];
  const keys = Object.keys(rep.daysByStaff);
  if (keys.length === 1) {
    const days = rep.daysByStaff[keys[0]];
    const person = rep.rows.find(r => r.staffId === keys[0]);
    sheets.push({
      name: `روزانه ${person?.staffName ?? ''}`,
      columns: ['تاریخ', 'روز هفته', 'وضعیت', 'تأخیر (دقیقه)', 'ترک زودتر (دقیقه)', 'کارکرد (دقیقه)', 'بدون ثبت خروج'],
      rows: days.map(d => [d.date, JALALI_DAYS[d.weekday] ?? '', STATE_NAMES[d.state], d.lateMin, d.earlyMin, d.workedMin, d.noCheckout ? 'بله' : 'خیر']),
    });
  }
  return exportXlsxMulti(`گزارش حضور ${fromIso} تا ${toIso}`, sheets);
}

/** Tab «گزارش»: Jalali month or custom range, per-person monthly sheet, daily sheet for one person, site/role comparison, Excel & print/PDF. */
export function ReportTab({ token, admin, onManual }: { token: string; admin: AdminData; onManual: (preset: ManualPreset) => void }) {
  const today = jalaliToday();
  const [mode, setMode] = useState<'month' | 'range'>('month');
  const [ym, setYm] = useState({ y: today[0], m: today[1] });
  const [fromJ, setFromJ] = useState<[number, number, number]>(today);
  const [toJ, setToJ] = useState<[number, number, number]>(today);
  const [locationId, setLocationId] = useState('');
  const [staffId, setStaffId] = useState('');
  const [exporting, setExporting] = useState(false);

  const years = useMemo(() => Array.from({ length: 5 }, (_, k) => today[0] - 3 + k), [today]);
  const fromIso = mode === 'month' ? (jalaliToIso(ym.y, ym.m, 1) ?? '') : (jalaliToIso(...fromJ) ?? '');
  const lastDay = mode === 'month' ? (jalaliToIso(ym.y, ym.m, 31) ?? (jalaliToIso(ym.y, ym.m, 30) ?? '')) : (jalaliToIso(...toJ) ?? '');
  const toIso = lastDay;
  const daysCount = fromIso && toIso ? Math.round((Date.parse(`${toIso}T00:00:00Z`) - Date.parse(`${fromIso}T00:00:00Z`)) / 864e5) + 1 : 0;
  const rangeError = !fromIso || !toIso ? 'تاریخ را کامل انتخاب کنید.' : fromIso > toIso ? 'تاریخ شروع باید قبل از پایان باشد.' : daysCount > 120 ? 'بازهٔ گزارش حداکثر ۱۲۰ روز است.' : '';
  const rangeValid = !rangeError;

  const q = useQuery({
    queryKey: ['attendance', 'report', token, fromIso, toIso, locationId, staffId],
    queryFn: () => getAttendanceReport({ data: { token, from: fromIso, to: toIso, locationId: locationId || undefined, staffId: staffId || undefined } }),
    enabled: rangeValid,
    staleTime: 30_000,
  });
  const rep = q.data;

  const doExcel = async () => {
    if (!rep) return;
    setExporting(true);
    try {
      await buildXlsx(rep, rep.from, rep.to);
    } finally {
      setExporting(false);
    }
  };

  const dailyFor = staffId && rep ? rep.daysByStaff[staffId] : undefined;
  const dailyPerson = staffId ? rep?.rows.find(r => r.staffId === staffId) : undefined;

  return (
    <div>
      <Card className="no-print">
        <div className="flex flex-wrap items-center gap-2">
          <div role="group" aria-label="نوع بازه" className="flex rounded-2xl bg-muted p-1">
            {(['month', 'range'] as const).map(m => (
              <button
                key={m}
                type="button"
                aria-pressed={mode === m}
                onClick={() => setMode(m)}
                className={`min-h-[44px] rounded-xl px-4 text-sm font-bold transition ${mode === m ? 'bg-card text-primary shadow-sm' : 'text-muted-foreground'}`}
              >
                {m === 'month' ? 'ماه شمسی' : 'بازهٔ دلخواه'}
              </button>
            ))}
          </div>
          {mode === 'month' && (
            <div className="flex min-w-0 flex-1 flex-wrap gap-2 sm:flex-none">
              <select aria-label="ماه" className={`${selCls} sm:w-40`} value={ym.m} onChange={e => setYm(v => ({ ...v, m: Number(e.target.value) }))}>
                {MONTHS.map((n, i) => (
                  <option key={n} value={i + 1}>
                    {n}
                  </option>
                ))}
              </select>
              <select aria-label="سال" className={`${selCls} sm:w-32`} value={ym.y} onChange={e => setYm(v => ({ ...v, y: Number(e.target.value) }))}>
                {years.map(y => (
                  <option key={y} value={y}>
                    {fa(y)}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>

        {mode === 'range' && (
          <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <span className="mb-1 block text-xs font-semibold text-muted-foreground">از تاریخ</span>
              <JalaliPicker value={fromJ} onChange={setFromJ} years={years} />
            </div>
            <div>
              <span className="mb-1 block text-xs font-semibold text-muted-foreground">تا تاریخ</span>
              <JalaliPicker value={toJ} onChange={setToJ} years={years} />
            </div>
          </div>
        )}

        <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label className="block">
            <span className="mb-1 block text-xs font-semibold text-muted-foreground">محل</span>
            <select aria-label="محل" className={selCls} value={locationId} onChange={e => setLocationId(e.target.value)}>
              <option value="">همهٔ محل‌های مجاز</option>
              {admin.locations.map(l => (
                <option key={l.id} value={l.id}>
                  {l.name}
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className="mb-1 block text-xs font-semibold text-muted-foreground">کاربر</span>
            <select aria-label="کاربر" className={selCls} value={staffId} onChange={e => setStaffId(e.target.value)}>
              <option value="">همهٔ کاربران مشمول</option>
              {admin.staff.map(s => (
                <option key={s.id} value={s.id}>
                  {s.name} — {s.roleTitle}
                </option>
              ))}
            </select>
          </label>
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 text-caption text-muted-foreground">
            <CalendarDays aria-hidden className="h-4 w-4" />
            {fromIso && toIso ? `${isoToJalali(fromIso)} تا ${isoToJalali(toIso)} (${fa(Math.max(0, daysCount))} روز)` : '—'}
          </span>
          <span className="ms-auto flex flex-wrap gap-2">
            {admin.canManage && (
              <Button
                type="button"
                variant="outline"
                className="h-[52px] rounded-2xl"
                onClick={() => onManual({ date: rep?.today, staffId: staffId || undefined, locationId: locationId || undefined })}
              >
                <Plus aria-hidden className="h-4 w-4" /> ثبت دستی
              </Button>
            )}
            <Button type="button" variant="outline" className="h-[52px] rounded-2xl" disabled={!rep || exporting} onClick={() => void doExcel()}>
              <Download aria-hidden className="h-4 w-4" /> {exporting ? 'در حال ساخت…' : 'خروجی Excel'}
            </Button>
            <Button type="button" variant="outline" className="h-[52px] rounded-2xl" disabled={!rep} onClick={() => window.print()}>
              <Printer aria-hidden className="h-4 w-4" /> چاپ / PDF
            </Button>
          </span>
        </div>
        {rangeError && (
          <p role="alert" className="mt-2 text-caption font-semibold text-destructive">
            {rangeError}
          </p>
        )}
      </Card>

      <div className="mt-4">
        {!rangeValid ? null : q.isLoading ? (
          <LoadingSkeleton rows={6} />
        ) : q.isError ? (
          <ErrorState message={q.error.message} onRetry={() => void q.refetch()} />
        ) : rep ? (
          <>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <h2 className="text-base font-extrabold">برگهٔ کارکرد</h2>
              <span className="text-caption text-muted-foreground">
                {isoToJalali(rep.from)} تا {isoToJalali(rep.to)}
              </span>
              {locationId && <Tag tone="info">{admin.locations.find(l => l.id === locationId)?.name ?? ''}</Tag>}
              {staffId && <Tag tone="info">{admin.staff.find(s => s.id === staffId)?.name ?? ''}</Tag>}
            </div>
            <div className="mt-3">
              <Totals rows={rep.rows} />
            </div>
            {rep.holidays.length > 0 && (
              <p className="mt-3 text-caption text-muted-foreground">تعطیلات رسمی این بازه: {rep.holidays.map(h => isoToJalali(h)).join('، ')}</p>
            )}

            {rep.rows.length === 0 ? (
              <div className="mt-4">
                <EmptyState icon={CalendarDays} title="برای این بازه کاربری ثبت نشده است">فیلترها را تغییر دهید یا از «ثبت دستی» استفاده کنید.</EmptyState>
              </div>
            ) : (
              <>
                <div role="region" aria-label="جدول خلاصهٔ حضور" tabIndex={0} className="mt-3 overflow-x-auto rounded-2xl border bg-card print:overflow-visible">
                  <table className="w-full min-w-[860px] border-collapse text-sm print:min-w-0">
                    <thead className="bg-muted/50">
                      <tr>
                        <th className={th}>نام</th>
                        <th className={th}>نقش / محل</th>
                        <th className={th}>شیفت</th>
                        <th className={`${th} ${num}`}>روز حاضر</th>
                        <th className={`${th} ${num}`}>غیبت</th>
                        <th className={`${th} ${num}`}>کارکرد</th>
                        <th className={`${th} ${num}`}>تأخیر</th>
                        <th className={`${th} ${num}`}>ترک زودتر</th>
                        <th className={`${th} ${num}`}>بدون خروج</th>
                      </tr>
                    </thead>
                    <tbody>
                      {rep.rows.map(r => (
                        <tr key={r.staffId} className={`border-t ${staffId === r.staffId ? 'bg-secondary/40' : ''}`}>
                          <td className={`${td} font-semibold`}>{r.staffName}</td>
                          <td className={td}>
                            <span className="block text-xs text-muted-foreground">
                              {r.roleTitle} · {r.locationName}
                            </span>
                          </td>
                          <td className={td}>{r.shiftName}</td>
                          <td className={`${td} ${num}`}>{fa(r.summary.daysPresent)}</td>
                          <td className={`${td} ${num}`}>{r.summary.daysAbsent ? <span className="font-semibold text-destructive">{fa(r.summary.daysAbsent)}</span> : fa(0)}</td>
                          <td className={`${td} ${num} font-semibold`}>{durationFa(r.summary.totalMin)}</td>
                          <td className={`${td} ${num}`}>{r.summary.lateDays ? `${fa(r.summary.lateDays)} روز · ${durationFa(r.summary.lateMin)}` : '—'}</td>
                          <td className={`${td} ${num}`}>{r.summary.earlyDays ? `${fa(r.summary.earlyDays)} روز · ${durationFa(r.summary.earlyMin)}` : '—'}</td>
                          <td className={`${td} ${num}`}>{r.summary.noCheckoutDays ? <span className="font-semibold text-warning">{fa(r.summary.noCheckoutDays)}</span> : '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {dailyFor && dailyFor.length > 0 && (
                  <div className="mt-6">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-sm font-extrabold">برگهٔ روزانهٔ {dailyPerson?.staffName ?? 'کاربر'}</h3>
                      <span className="text-caption text-muted-foreground">{admin.staff.find(s => s.id === staffId)?.roleTitle}</span>
                    </div>
                    <div role="region" aria-label="برگهٔ روزانه" tabIndex={0} className="mt-2 overflow-x-auto rounded-2xl border bg-card print:overflow-visible">
                      <table className="w-full min-w-[640px] border-collapse text-sm print:min-w-0">
                        <thead className="bg-muted/50">
                          <tr>
                            <th className={th}>تاریخ</th>
                            <th className={th}>روز هفته</th>
                            <th className={th}>وضعیت</th>
                            <th className={`${th} ${num}`}>تأخیر</th>
                            <th className={`${th} ${num}`}>ترک زودتر</th>
                            <th className={`${th} ${num}`}>کارکرد</th>
                            <th className={`${th} ${num}`}>بدون خروج</th>
                          </tr>
                        </thead>
                        <tbody>
                          {dailyFor.map(d => (
                            <tr key={d.date} className="border-t">
                              <td className={`${td} tabular-nums`}>{isoToJalali(d.date)}</td>
                              <td className={td}>{JALALI_DAYS[d.weekday] ?? '—'}</td>
                              <td className={td}>
                                <Tag tone={STATE_TONE[d.state]}>{STATE_NAMES[d.state]}</Tag>
                              </td>
                              <td className={`${td} ${num}`}>{d.lateMin ? durationFa(d.lateMin) : '—'}</td>
                              <td className={`${td} ${num}`}>{d.earlyMin ? durationFa(d.earlyMin) : '—'}</td>
                              <td className={`${td} ${num} font-semibold`}>{d.workedMin ? durationFa(d.workedMin) : '—'}</td>
                              <td className={`${td} ${num}`}>{d.noCheckout ? <span className="font-semibold text-warning">بله</span> : '—'}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}

                <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-2">
                  <GroupTable title="مقایسهٔ محل‌ها" rows={rep.byLocation} />
                  <GroupTable title="مقایسهٔ نقش‌ها" rows={rep.byRole} />
                </div>
              </>
            )}
          </>
        ) : null}
      </div>
    </div>
  );
}

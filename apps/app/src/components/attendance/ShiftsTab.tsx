import { useEffect, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { CalendarOff, CalendarPlus, Clock, Pencil, Plus, Save, UserCog } from 'lucide-react';
import { Button } from '@project/components/ui/button';
import { Input } from '@project/components/ui/input';
import { Switch } from '@project/components/ui/switch';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@project/components/ui/dialog';
import { deleteAttendanceShift, removeAttendanceAssignment, removeAttendanceHoliday, saveAttendanceAssignment, saveAttendanceHoliday, saveAttendanceShift } from '../../lib/attendance.functions';
import { JALALI_DAYS, minuteLabel } from '../../lib/attendance';
import { fa, isoToJalali, jalaliToday, jalaliToIso } from '../../lib/jalali';
import { JalaliPicker } from '../JalaliPicker';
import { Card, EmptyState, SectionTitle } from '../ds';
import { Tag } from '../ui-bits';
import { useConfirm } from '../useConfirm';
import { hhmmOf, minOf, selCls, type AdminData, type AssignmentRow, type ShiftRow } from './types';

type ShiftDraft = { id?: string; name: string; start: string; end: string; graceLate: string; graceEarly: string; days: number[]; locationId: string };
type AssignDraft = { target: 'staff' | 'role'; staffId: string; roleId: string; shiftId: string; bounded: boolean; from: [number, number, number]; to: [number, number, number] };

const EMPTY_SHIFT: ShiftDraft = { name: '', start: '08:00', end: '16:00', graceLate: '15', graceEarly: '15', days: [0, 1, 2, 3, 4, 5], locationId: '' };

/** Tab «شیفت‌ها و تعطیلات»: shifts (with Jalali weekdays & graces), shift→person/role assignments and holiday calendar. */
export function ShiftsTab({ token, admin }: { token: string; admin: AdminData }) {
  const qc = useQueryClient();
  const [dialog, ask] = useConfirm();
  const today = jalaliToday();
  const years = Array.from({ length: 5 }, (_, k) => today[0] - 3 + k);
  const locNameOf = (id: string) => admin.locations.find(l => l.id === id)?.name ?? '';
  const shiftNameOf = (id: string) => admin.shifts.find(s => s.id === id)?.name ?? '—';

  const [shiftDraft, setShiftDraft] = useState<ShiftDraft | null>(null);
  const [assignDraft, setAssignDraft] = useState<AssignDraft | null>(null);
  const [formErr, setFormErr] = useState('');
  const [holidayDate, setHolidayDate] = useState<[number, number, number]>(today);
  const [holidayTitle, setHolidayTitle] = useState('');

  useEffect(() => {
    setFormErr('');
  }, [shiftDraft, assignDraft]);

  const after = (msg: string) => {
    toast.success(msg);
    return qc.invalidateQueries({ queryKey: ['attendance'] });
  };

  const saveShift = useMutation({
    mutationFn: (d: ShiftDraft) =>
      saveAttendanceShift({
        data: {
          token,
          id: d.id,
          name: d.name.trim(),
          startMin: minOf(d.start),
          endMin: minOf(d.end),
          graceLateMin: Number(d.graceLate) || 0,
          graceEarlyMin: Number(d.graceEarly) || 0,
          days: d.days,
          locationId: d.locationId || undefined,
        },
      }),
    onSuccess: (_r, d) => {
      setShiftDraft(null);
      return after(d.id ? 'شیفت ویرایش شد' : 'شیفت ساخته شد');
    },
    onError: e => setFormErr(e.message),
  });

  const removeShift = useMutation({
    mutationFn: (id: string) => deleteAttendanceShift({ data: { token, id } }),
    onSuccess: () => after('شیفت غیرفعال شد (رکورد برای سابقه حفظ شد)'),
    onError: e => toast.error(e.message),
  });

  const saveAssign = useMutation({
    mutationFn: (d: AssignDraft) =>
      saveAttendanceAssignment({
        data: {
          token,
          staffId: d.target === 'staff' ? d.staffId : undefined,
          roleId: d.target === 'role' ? d.roleId : undefined,
          shiftId: d.shiftId,
          fromDate: d.bounded ? (jalaliToIso(...d.from) ?? undefined) : undefined,
          toDate: d.bounded ? (jalaliToIso(...d.to) ?? undefined) : undefined,
        },
      }),
    onSuccess: () => {
      setAssignDraft(null);
      return after('تخصیص شیفت ذخیره شد');
    },
    onError: e => setFormErr(e.message),
  });

  const endAssign = useMutation({
    mutationFn: (id: string) => removeAttendanceAssignment({ data: { token, id } }),
    onSuccess: () => after('تخصیص پایان یافت (غیرفعال شد؛ سابقه حفظ شد)'),
    onError: e => toast.error(e.message),
  });

  const addHoliday = useMutation({
    mutationFn: (v: { date: string; title: string }) => saveAttendanceHoliday({ data: { token, ...v } }),
    onSuccess: () => {
      setHolidayTitle('');
      return after('تعطیلی ثبت شد');
    },
    onError: e => toast.error(e.message),
  });

  const removeHoliday = useMutation({
    mutationFn: (id: string) => removeAttendanceHoliday({ data: { token, id } }),
    onSuccess: () => after('تعطیلی حذف شد (غیرفعال شد)'),
    onError: e => toast.error(e.message),
  });

  const openNewShift = () => {
    setFormErr('');
    setShiftDraft({ ...EMPTY_SHIFT });
  };
  const openEditShift = (s: ShiftRow) => {
    setFormErr('');
    setShiftDraft({
      id: s.id,
      name: s.name,
      start: hhmmOf(s.startMin),
      end: hhmmOf(s.endMin),
      graceLate: String(s.graceLateMin),
      graceEarly: String(s.graceEarlyMin),
      days: s.days,
      locationId: s.locationId,
    });
  };

  const openNewAssign = () => {
    setFormErr('');
    setAssignDraft({ target: 'staff', staffId: admin.staff[0]?.id ?? '', roleId: admin.roles[0]?.id ?? '', shiftId: admin.shifts[0]?.id ?? '', bounded: false, from: today, to: today });
  };

  const shiftValid = Boolean(
    shiftDraft &&
      shiftDraft.name.trim().length >= 2 &&
      Number.isFinite(minOf(shiftDraft.start)) &&
      Number.isFinite(minOf(shiftDraft.end)) &&
      minOf(shiftDraft.start) !== minOf(shiftDraft.end) &&
      shiftDraft.days.length > 0 &&
      /^\d{1,3}$/.test(shiftDraft.graceLate.trim()) &&
      /^\d{1,3}$/.test(shiftDraft.graceEarly.trim()) &&
      Number(shiftDraft.graceLate) <= 240 &&
      Number(shiftDraft.graceEarly) <= 240,
  );
  const assignValid = Boolean(assignDraft && assignDraft.shiftId && (assignDraft.target === 'staff' ? assignDraft.staffId : assignDraft.roleId));
  const holidayIso = jalaliToIso(...holidayDate);
  const activeHolidays = admin.holidays.filter(h => h.active);
  const activeAssigns: AssignmentRow[] = admin.assignments.filter(a => a.active);

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-caption text-muted-foreground">شیفت‌ها مبنای محاسبهٔ تأخیر، ترک زودتر و غیبت در گزارش‌ها هستند. روزهای هفته شمسی از شنبه تا جمعه است.</p>
        {admin.canManage && (
          <Button type="button" className="h-[52px] rounded-2xl" onClick={openNewShift}>
            <Plus aria-hidden className="h-4 w-4" /> شیفت جدید
          </Button>
        )}
      </div>

      <SectionTitle title="شیفت‌ها" />
      {admin.shifts.length === 0 ? (
        <EmptyState icon={Clock} title="هنوز شیفتی تعریف نشده است">
          مثلاً «اداری ۸ تا ۱۶، شنبه تا پنجشنبه، ۱۵ دقیقه ارفاق» بسازید و به کاربر یا نقش تخصیص دهید. بدون شیفت، فقط حضور و کارکرد محاسبه می‌شود و غیبت/تأخیر معنا ندارد.
        </EmptyState>
      ) : (
        <div className="space-y-3">
          {admin.shifts.map(s => (
            <Card key={s.id} className="p-4">
              <div className="flex flex-wrap items-start gap-3">
                <span aria-hidden className="mt-0.5 grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-secondary text-primary">
                  <Clock className="h-5 w-5" />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <b className="text-sm">{s.name}</b>
                    <Tag tone="info">
                      {minuteLabel(s.startMin)} تا {minuteLabel(s.endMin)}
                    </Tag>
                    {s.locationId && <Tag tone="muted">{locNameOf(s.locationId) || 'محل'}</Tag>}
                  </div>
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {JALALI_DAYS.map((d, i) => (
                      <Tag key={d} tone={s.days.includes(i) ? 'ok' : 'muted'}>
                        {d}
                      </Tag>
                    ))}
                  </div>
                  <p className="mt-1.5 text-caption text-muted-foreground">
                    ارفاق تأخیر: {fa(s.graceLateMin)} دقیقه · ارفاق ترک زودتر: {fa(s.graceEarlyMin)} دقیقه
                  </p>
                </div>
                {admin.canManage && (
                  <div className="no-print flex shrink-0 flex-wrap gap-2">
                    <Button type="button" variant="outline" size="sm" className="h-[52px] rounded-2xl" onClick={() => openEditShift(s)}>
                      <Pencil aria-hidden className="h-4 w-4" /> ویرایش
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="h-[52px] rounded-2xl border-destructive/40 text-destructive"
                      disabled={removeShift.isPending}
                      onClick={() =>
                        ask({
                          title: 'غیرفعال‌سازی این شیفت؟',
                          body: 'شیفت از فهرست انتخاب خارج می‌شود ولی رکورد و تخصیص‌های گذشته حفظ می‌شوند. کارکنان بدون شیفت دیگر غیبت/تأخیر محاسبه نمی‌شوند.',
                          confirm: 'غیرفعال‌سازی',
                          danger: true,
                          onConfirm: () => removeShift.mutate(s.id),
                        })
                      }
                    >
                      غیرفعال‌سازی
                    </Button>
                  </div>
                )}
              </div>
            </Card>
          ))}
        </div>
      )}

      <SectionTitle
        title="تخصیص شیفت"
        action={
          admin.canManage ? (
            <Button type="button" variant="outline" className="h-[52px] rounded-2xl" disabled={admin.shifts.length === 0} onClick={openNewAssign}>
              <Plus aria-hidden className="h-4 w-4" /> تخصیص جدید
            </Button>
          ) : undefined
        }
      />
      {activeAssigns.length === 0 ? (
        <EmptyState icon={UserCog} title="هنوز شیفتی به کسی تخصیص داده نشده است">
          تخصیص به کاربر (اولویت دارد) یا به نقش انجام می‌شود؛ می‌توانید بازهٔ تاریخ هم تعیین کنید.
        </EmptyState>
      ) : (
        <Card className="divide-y p-0">
          {activeAssigns.map(a => (
            <div key={a.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
              <span aria-hidden className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-muted text-muted-foreground">
                <UserCog className="h-5 w-5" />
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <b className="text-sm">{a.staffId ? a.staffName : `نقش: ${a.roleName}`}</b>
                  <Tag tone="info">{shiftNameOf(a.shiftId)}</Tag>
                  {a.staffId ? <Tag tone="ok">کاربر</Tag> : <Tag tone="muted">نقش</Tag>}
                </div>
                <p className="mt-1 text-caption text-muted-foreground">
                  {a.fromDate || a.toDate ? `از ${a.fromDate ? isoToJalali(a.fromDate) : 'ابتدا'} تا ${a.toDate ? isoToJalali(a.toDate) : 'نامحدود'}` : 'بدون محدودیت تاریخ'}
                </p>
              </div>
              {admin.canManage && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="no-print h-[52px] shrink-0 rounded-2xl"
                  disabled={endAssign.isPending}
                  onClick={() =>
                    ask({
                      title: 'پایان این تخصیص؟',
                      body: 'تخصیص غیرفعال می‌شود ولی رکورد در سابقه می‌ماند.',
                      confirm: 'پایان تخصیص',
                      danger: true,
                      onConfirm: () => endAssign.mutate(a.id),
                    })
                  }
                >
                  پایان
                </Button>
              )}
            </div>
          ))}
        </Card>
      )}

      <SectionTitle title="تعطیلات رسمی" />
      {admin.canManage && (
        <Card className="no-print mb-3">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
            <div>
              <span className="mb-1 block text-xs font-semibold text-muted-foreground">تاریخ تعطیلی</span>
              <JalaliPicker value={holidayDate} onChange={setHolidayDate} years={years} />
            </div>
            <label className="block">
              <span className="mb-1 block text-xs font-semibold text-muted-foreground">عنوان</span>
              <Input aria-label="عنوان تعطیلی" className="h-[52px] rounded-2xl" placeholder="مثلاً: تعطیل رسمی" value={holidayTitle} onChange={e => setHolidayTitle(e.target.value)} />
            </label>
            <Button
              type="button"
              className="h-[52px] rounded-2xl"
              disabled={!holidayIso || holidayTitle.trim().length < 2 || addHoliday.isPending}
              onClick={() => holidayIso && addHoliday.mutate({ date: holidayIso, title: holidayTitle.trim() })}
            >
              <CalendarPlus aria-hidden className="h-4 w-4" /> افزودن تعطیلی
            </Button>
          </div>
          <p className="mt-2 text-caption text-muted-foreground">روزهای تعطیل نه «غیبت» حساب می‌شوند و نه تأخیر/ترک زودتر دارند.</p>
        </Card>
      )}
      {activeHolidays.length === 0 ? (
        <EmptyState icon={CalendarOff} title="تعطیلی رسمی ثبت نشده است">تعطیلات رسمی را اینجا اضافه کنید تا در گزارش‌های کارکرد و غیبت لحاظ شوند.</EmptyState>
      ) : (
        <Card className="divide-y p-0">
          {activeHolidays.map(h => (
            <div key={h.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
              <span aria-hidden className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-warning-soft text-warning">
                <CalendarOff className="h-5 w-5" />
              </span>
              <div className="min-w-0 flex-1">
                <b className="text-sm">{h.title}</b>
                <p className="mt-1 text-caption text-muted-foreground tabular-nums">{h.jalali}</p>
              </div>
              {admin.canManage && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="no-print h-[52px] shrink-0 rounded-2xl"
                  disabled={removeHoliday.isPending}
                  onClick={() =>
                    ask({
                      title: 'حذف این تعطیلی؟',
                      body: 'این روز دیگر تعطیل حساب نمی‌شود (رکورد غیرفعال می‌ماند).',
                      confirm: 'حذف تعطیلی',
                      danger: true,
                      onConfirm: () => removeHoliday.mutate(h.id),
                    })
                  }
                >
                  حذف
                </Button>
              )}
            </div>
          ))}
        </Card>
      )}

      <Dialog open={Boolean(shiftDraft)} onOpenChange={v => !v && setShiftDraft(null)}>
        <DialogContent dir="rtl" className="max-h-[92dvh] w-[94%] max-w-lg overflow-y-auto rounded-3xl">
          <DialogHeader className="text-right sm:text-right">
            <DialogTitle>{shiftDraft?.id ? 'ویرایش شیفت' : 'شیفت جدید'}</DialogTitle>
          </DialogHeader>
          {shiftDraft && (
            <div className="space-y-3">
              <label className="block">
                <span className="mb-1 block text-xs font-semibold text-muted-foreground">نام شیفت</span>
                <Input aria-label="نام شیفت" className="h-[52px] rounded-2xl" placeholder="مثلاً: اداری" value={shiftDraft.name} maxLength={60} onChange={e => setShiftDraft({ ...shiftDraft, name: e.target.value })} />
              </label>
              <div className="grid grid-cols-2 gap-3">
                <label className="block">
                  <span className="mb-1 block text-xs font-semibold text-muted-foreground">ساعت شروع</span>
                  <Input aria-label="ساعت شروع" type="time" dir="ltr" value={shiftDraft.start} onChange={e => setShiftDraft({ ...shiftDraft, start: e.target.value })} className="h-[52px] rounded-2xl text-center font-mono text-base" />
                </label>
                <label className="block">
                  <span className="mb-1 block text-xs font-semibold text-muted-foreground">ساعت پایان</span>
                  <Input aria-label="ساعت پایان" type="time" dir="ltr" value={shiftDraft.end} onChange={e => setShiftDraft({ ...shiftDraft, end: e.target.value })} className="h-[52px] rounded-2xl text-center font-mono text-base" />
                </label>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <label className="block">
                  <span className="mb-1 block text-xs font-semibold text-muted-foreground">ارفاق تأخیر (دقیقه)</span>
                  <Input aria-label="ارفاق تأخیر" type="number" inputMode="numeric" dir="ltr" min={0} max={240} value={shiftDraft.graceLate} onChange={e => setShiftDraft({ ...shiftDraft, graceLate: e.target.value })} className="h-[52px] rounded-2xl text-center text-base" />
                </label>
                <label className="block">
                  <span className="mb-1 block text-xs font-semibold text-muted-foreground">ارفاق ترک زودتر (دقیقه)</span>
                  <Input aria-label="ارفاق ترک زودتر" type="number" inputMode="numeric" dir="ltr" min={0} max={240} value={shiftDraft.graceEarly} onChange={e => setShiftDraft({ ...shiftDraft, graceEarly: e.target.value })} className="h-[52px] rounded-2xl text-center text-base" />
                </label>
              </div>
              <div>
                <span className="mb-1 block text-xs font-semibold text-muted-foreground">روزهای کاری (حداقل یکی)</span>
                <div role="group" aria-label="روزهای کاری" className="flex flex-wrap gap-1.5">
                  {JALALI_DAYS.map((d, i) => {
                    const on = shiftDraft.days.includes(i);
                    return (
                      <button
                        key={d}
                        type="button"
                        aria-pressed={on}
                        onClick={() => setShiftDraft({ ...shiftDraft, days: on ? shiftDraft.days.filter(x => x !== i) : [...shiftDraft.days, i].sort() })}
                        className={`min-h-[44px] rounded-xl border px-3 text-xs font-bold transition ${on ? 'border-primary bg-primary text-primary-foreground' : 'border-input bg-card text-muted-foreground'}`}
                      >
                        {d}
                      </button>
                    );
                  })}
                </div>
              </div>
              <label className="block">
                <span className="mb-1 block text-xs font-semibold text-muted-foreground">محل (اختیاری)</span>
                <select aria-label="محل" className={selCls} value={shiftDraft.locationId} onChange={e => setShiftDraft({ ...shiftDraft, locationId: e.target.value })}>
                  <option value="">همهٔ محل‌ها</option>
                  {admin.locations.map(l => (
                    <option key={l.id} value={l.id}>
                      {l.name}
                    </option>
                  ))}
                </select>
              </label>
              {shiftDraft.end && shiftDraft.start && minOf(shiftDraft.start) === minOf(shiftDraft.end) && (
                <p role="alert" className="text-caption font-semibold text-destructive">
                  ساعت شروع و پایان نباید یکی باشند.
                </p>
              )}
              {formErr && (
                <p role="alert" className="text-caption font-semibold text-destructive">
                  {formErr}
                </p>
              )}
              <Button className="h-[52px] w-full rounded-2xl text-base" disabled={!shiftValid || saveShift.isPending} onClick={() => shiftDraft && saveShift.mutate(shiftDraft)}>
                <Save aria-hidden className="h-5 w-5" /> {shiftDraft.id ? 'ذخیرهٔ تغییرات' : 'ساخت شیفت'}
              </Button>
            </div>
          )}
        </DialogContent>
      </Dialog>

      <Dialog open={Boolean(assignDraft)} onOpenChange={v => !v && setAssignDraft(null)}>
        <DialogContent dir="rtl" className="max-h-[92dvh] w-[94%] max-w-lg overflow-y-auto rounded-3xl">
          <DialogHeader className="text-right sm:text-right">
            <DialogTitle>تخصیص شیفت</DialogTitle>
          </DialogHeader>
          {assignDraft && (
            <div className="space-y-3">
              <div>
                <span className="mb-1 block text-xs font-semibold text-muted-foreground">به چه کسی؟</span>
                <div role="group" aria-label="نوع تخصیص" className="flex rounded-2xl bg-muted p-1">
                  {(['staff', 'role'] as const).map(t => (
                    <button
                      key={t}
                      type="button"
                      aria-pressed={assignDraft.target === t}
                      onClick={() => setAssignDraft({ ...assignDraft, target: t })}
                      className={`min-h-[44px] flex-1 rounded-xl px-4 text-sm font-bold transition ${assignDraft.target === t ? 'bg-card text-primary shadow-sm' : 'text-muted-foreground'}`}
                    >
                      {t === 'staff' ? 'کاربر مشخص' : 'نقش'}
                    </button>
                  ))}
                </div>
              </div>
              {assignDraft.target === 'staff' ? (
                <label className="block">
                  <span className="mb-1 block text-xs font-semibold text-muted-foreground">کاربر</span>
                  <select aria-label="کاربر" className={selCls} value={assignDraft.staffId} onChange={e => setAssignDraft({ ...assignDraft, staffId: e.target.value })}>
                    <option value="">انتخاب کنید</option>
                    {admin.staff.map(s => (
                      <option key={s.id} value={s.id}>
                        {s.name} — {s.roleTitle}
                      </option>
                    ))}
                  </select>
                </label>
              ) : (
                <label className="block">
                  <span className="mb-1 block text-xs font-semibold text-muted-foreground">نقش</span>
                  <select aria-label="نقش" className={selCls} value={assignDraft.roleId} onChange={e => setAssignDraft({ ...assignDraft, roleId: e.target.value })}>
                    <option value="">انتخاب کنید</option>
                    {admin.roles.filter(r => r.tracked).map(r => (
                      <option key={r.id} value={r.id}>
                        {r.name}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <label className="block">
                <span className="mb-1 block text-xs font-semibold text-muted-foreground">شیفت</span>
                <select aria-label="شیفت" className={selCls} value={assignDraft.shiftId} onChange={e => setAssignDraft({ ...assignDraft, shiftId: e.target.value })}>
                  <option value="">انتخاب کنید</option>
                  {admin.shifts.map(s => (
                    <option key={s.id} value={s.id}>
                      {s.name} ({minuteLabel(s.startMin)}–{minuteLabel(s.endMin)})
                    </option>
                  ))}
                </select>
              </label>
              <label className="flex min-h-[52px] cursor-pointer items-center gap-2 rounded-2xl border bg-card px-3 text-sm">
                <Switch checked={assignDraft.bounded} onCheckedChange={v => setAssignDraft({ ...assignDraft, bounded: v })} aria-label="محدود به بازهٔ تاریخ" />
                محدود به بازهٔ تاریخ
              </label>
              {assignDraft.bounded && (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <span className="mb-1 block text-xs font-semibold text-muted-foreground">از تاریخ</span>
                    <JalaliPicker value={assignDraft.from} onChange={v => setAssignDraft({ ...assignDraft, from: v })} years={years} />
                  </div>
                  <div>
                    <span className="mb-1 block text-xs font-semibold text-muted-foreground">تا تاریخ</span>
                    <JalaliPicker value={assignDraft.to} onChange={v => setAssignDraft({ ...assignDraft, to: v })} years={years} />
                  </div>
                </div>
              )}
              <p className="rounded-2xl bg-muted/60 p-3 text-caption leading-6 text-muted-foreground">تخصیص کاربر بر تخصیص نقش اولویت دارد. بدون بازهٔ تاریخ، از امروز و تا پایان تخصیص معتبر است.</p>
              {formErr && (
                <p role="alert" className="text-caption font-semibold text-destructive">
                  {formErr}
                </p>
              )}
              <Button className="h-[52px] w-full rounded-2xl text-base" disabled={!assignValid || saveAssign.isPending} onClick={() => assignDraft && saveAssign.mutate(assignDraft)}>
                <Save aria-hidden className="h-5 w-5" /> ذخیرهٔ تخصیص
              </Button>
            </div>
          )}
        </DialogContent>
      </Dialog>
      {dialog}
    </div>
  );
}

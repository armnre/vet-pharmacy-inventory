import { useEffect, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Save } from 'lucide-react';
import { Button } from '@project/components/ui/button';
import { Input } from '@project/components/ui/input';
import { Textarea } from '@project/components/ui/textarea';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@project/components/ui/dialog';
import { saveManualAttendance } from '../../lib/attendance.functions';
import { tehranIso, tehranMinutes } from '../../lib/attendance';
import { dateToJalali, isoToJalali, jalaliToIso, todayIso } from '../../lib/jalali';
import { JalaliPicker } from '../JalaliPicker';
import { hhmmOf, selCls, type AdminData, type AttStaff } from './types';

export type ManualPreset = {
  sessionId?: string;
  staffId?: string;
  date?: string;
  locationId?: string;
  checkInAt?: string;
  checkOutAt?: string | null;
};

/**
 * Manual attendance entry (new row) or correction of an existing session. A reason is mandatory and
 * the server keeps the original rows and writes an audit-log entry.
 */
export function ManualAttendanceDialog({
  open,
  onClose,
  token,
  staff,
  locations,
  preset,
  onDone,
}: {
  open: boolean;
  onClose: () => void;
  token: string;
  staff: AttStaff[];
  locations: AdminData['locations'];
  preset: ManualPreset;
  onDone: () => void;
}) {
  const qc = useQueryClient();
  const isSession = Boolean(preset.sessionId);
  const [staffId, setStaffId] = useState('');
  const [locationId, setLocationId] = useState('');
  const [date, setDate] = useState<[number, number, number]>(() => dateToJalali());
  const [inTime, setInTime] = useState('08:00');
  const [outTime, setOutTime] = useState('');
  const [reason, setReason] = useState('');
  const [note, setNote] = useState('');

  useEffect(() => {
    if (!open) return;
    const iso = preset.checkInAt ? tehranIso(Date.parse(preset.checkInAt)) : preset.date || todayIso();
    setStaffId(preset.staffId ?? '');
    setLocationId(preset.locationId ?? '');
    setDate(dateToJalali(Date.parse(`${iso}T12:00:00Z`)));
    setInTime(preset.checkInAt ? hhmmOf(tehranMinutes(Date.parse(preset.checkInAt))) : '08:00');
    setOutTime(preset.checkInAt && preset.checkOutAt ? hhmmOf(tehranMinutes(Date.parse(preset.checkOutAt))) : '');
    setReason('');
    setNote('');
  }, [open, preset]);

  const t = dateToJalali();
  const years = Array.from({ length: 5 }, (_, k) => t[0] - 3 + k);
  const iso = jalaliToIso(...date);
  const pickedStaff = staff.find(s => s.id === staffId);
  const valid = Boolean(staffId && locationId && iso && inTime && (!isSession || outTime) && reason.trim().length >= 3);

  const save = useMutation({
    mutationFn: () =>
      saveManualAttendance({
        data: {
          token,
          staffId,
          locationId,
          date: iso!,
          inTime,
          outTime: outTime || undefined,
          reason: reason.trim(),
          sessionId: preset.sessionId,
          note: note.trim() || undefined,
        },
      }),
    onSuccess: () => {
      toast.success(isSession ? 'اصلاح دستی ثبت شد و در لاگ ممیزی آمد' : 'ثبت دستی انجام شد و در لاگ ممیزی آمد');
      onDone();
      return qc.invalidateQueries({ queryKey: ['attendance'] });
    },
    onError: e => toast.error(e.message),
  });

  return (
    <Dialog open={open} onOpenChange={v => !v && onClose()}>
      <DialogContent dir="rtl" className="max-h-[92dvh] w-[94%] max-w-lg overflow-y-auto rounded-3xl">
        <DialogHeader className="text-right sm:text-right">
          <DialogTitle>{isSession ? 'اصلاح دستی نشست حضور' : 'ثبت دستی حضور و خروج'}</DialogTitle>
        </DialogHeader>
        <div className="space-y-3">
          <p className="rounded-2xl bg-muted/60 p-3 text-caption leading-6 text-muted-foreground">
            {isSession
              ? 'ساعت ورود و خروج این نشست اصلاح می‌شود. رکورد اصلی حذف نمی‌شود، نشست با علامت «دستی» می‌ماند و اصلاح با نام شما در لاگ ممیزی ثبت می‌شود.'
              : 'ثبت دستی برای زمانی است که اسکن ممکن نبوده (مثلاً قطعی اینترنت یا فراموشی). دلیل الزامی است و در لاگ ممیزی ثبت می‌شود.'}
          </p>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="block">
              <span className="mb-1 block text-xs font-semibold text-muted-foreground">کاربر</span>
              <select aria-label="کاربر" className={selCls} value={staffId} disabled={isSession} onChange={e => setStaffId(e.target.value)}>
                <option value="">انتخاب کنید</option>
                {staff.map(s => (
                  <option key={s.id} value={s.id}>
                    {s.name} — {s.roleTitle}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="mb-1 block text-xs font-semibold text-muted-foreground">محل</span>
              <select aria-label="محل" className={selCls} value={locationId} disabled={isSession} onChange={e => setLocationId(e.target.value)}>
                <option value="">انتخاب کنید</option>
                {locations.map(l => (
                  <option key={l.id} value={l.id}>
                    {l.name}
                  </option>
                ))}
              </select>
            </label>
          </div>
          {pickedStaff && !pickedStaff.locationIds.includes(locationId) && locationId && (
            <p className="text-caption text-muted-foreground">توجه: این کاربر به این محل تخصیص داده نشده است.</p>
          )}
          <div>
            <span className="mb-1 block text-xs font-semibold text-muted-foreground">تاریخ {iso ? `— ${isoToJalali(iso)}` : ''}</span>
            {isSession ? (
              <div className="flex h-[52px] items-center rounded-2xl border border-input bg-muted/50 px-3 text-sm">{iso ? isoToJalali(iso) : '—'}</div>
            ) : (
              <JalaliPicker value={date} onChange={setDate} years={years} />
            )}
          </div>
          <div className="grid grid-cols-2 gap-3">
            <label className="block">
              <span className="mb-1 block text-xs font-semibold text-muted-foreground">ساعت ورود</span>
              <Input aria-label="ساعت ورود" type="time" dir="ltr" value={inTime} onChange={e => setInTime(e.target.value)} className="h-[52px] rounded-2xl text-center font-mono text-base" />
            </label>
            <label className="block">
              <span className="mb-1 block text-xs font-semibold text-muted-foreground">ساعت خروج{isSession ? ' (الزامی)' : ' (اختیاری)'}</span>
              <Input aria-label="ساعت خروج" type="time" dir="ltr" value={outTime} onChange={e => setOutTime(e.target.value)} className="h-[52px] rounded-2xl text-center font-mono text-base" />
            </label>
          </div>
          {!isSession && !outTime && <p className="text-caption text-muted-foreground">بدون ساعت خروج، نشست به‌صورت «باز» ثبت می‌شود؛ بعداً می‌توانید خروج را اسکن یا اصلاح کنید.</p>}
          <label className="block">
            <span className="mb-1 block text-xs font-semibold text-muted-foreground">دلیل (الزامی)</span>
            <Textarea aria-label="دلیل" className="rounded-2xl" placeholder="مثلاً: قطعی اینترنت محل یا فراموشی اسکن خروج" value={reason} onChange={e => setReason(e.target.value)} />
          </label>
          <label className="block">
            <span className="mb-1 block text-xs font-semibold text-muted-foreground">یادداشت (اختیاری)</span>
            <Input aria-label="یادداشت" className="h-[52px] rounded-2xl" value={note} onChange={e => setNote(e.target.value)} />
          </label>
          <Button className="h-[52px] w-full rounded-2xl text-base" disabled={!valid || save.isPending} onClick={() => save.mutate()}>
            <Save aria-hidden className="h-5 w-5" /> {isSession ? 'ثبت اصلاح' : 'ثبت دستی'}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

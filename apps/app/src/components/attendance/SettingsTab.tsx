import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Save, Wrench } from 'lucide-react';
import { Button } from '@project/components/ui/button';
import { Input } from '@project/components/ui/input';
import { Switch } from '@project/components/ui/switch';
import { getSystemSettings, saveSystemSettings } from '../../lib/settings.functions';
import { runAttendanceMaintenance, setAttendanceEnabled } from '../../lib/attendance.functions';
import type { AppSettings } from '../../lib/constants';
import { useSession } from '../../lib/session';
import { fa } from '../../lib/jalali';
import { Card, ErrorState, LoadingSkeleton } from '../ds';
import { useConfirm } from '../useConfirm';
import type { AdminData } from './types';

const RANGES: Partial<Record<keyof AppSettings, [number, number]>> = {
  attendanceMaxAccuracyM: [10, 1000],
  attendanceMinIntervalSec: [10, 3600],
  attendanceAutoCloseHours: [1, 48],
  attendanceRetentionDays: [30, 3650],
  attendanceLateSyncHours: [1, 168],
};

/** Tab «تنظیمات»: the attendance settings that live in the system settings row, plus running maintenance now. */
export function SettingsTab({ token, admin }: { token: string; admin: AdminData }) {
  const qc = useQueryClient();
  const { me } = useSession();
  const [dialog, ask] = useConfirm();
  const canEdit = Boolean(me.permissions?.includes('settings-manage'));
  const q = useQuery({ queryKey: ['settings'], queryFn: () => getSystemSettings({ data: { token } }), enabled: canEdit });
  const [form, setForm] = useState<AppSettings | null>(null);
  useEffect(() => {
    if (q.data && !form) setForm(q.data);
  }, [q.data, form]);

  const save = useMutation({
    mutationFn: (s: AppSettings) => saveSystemSettings({ data: { token, settings: s } }),
    onSuccess: () => {
      toast.success('تنظیمات حضور و غیاب ذخیره شد');
      return qc.invalidateQueries();
    },
    onError: e => toast.error(e.message),
  });

  // The master switch persists the moment it is flipped; leaving the tab with unsaved edits must never
  // silently leave attendance off.
  const toggleEnabled = useMutation({
    mutationFn: (enabled: boolean) => setAttendanceEnabled({ data: { token, enabled } }),
    onMutate: enabled => setForm(f => (f ? { ...f, attendanceEnabled: enabled } : f)),
    onSuccess: (_r, enabled) => {
      toast.success(enabled ? 'سامانهٔ حضور و غیاب روشن شد' : 'سامانهٔ حضور و غیاب خاموش شد');
      return Promise.all([qc.invalidateQueries({ queryKey: ['attendance'] }), qc.invalidateQueries({ queryKey: ['settings'] })]);
    },
    onError: (e, enabled) => {
      setForm(f => (f ? { ...f, attendanceEnabled: !enabled } : f));
      toast.error(e.message);
    },
  });

  const maint = useMutation({
    mutationFn: () => runAttendanceMaintenance({ data: { token } }),
    onSuccess: r => {
      toast.success(`بستن خودکار: ${fa(r.closed)} نشست · پاک‌سازی مختصات قدیمی: ${fa(r.purged)} رویداد · پاک‌سازی عکس/فیلم قدیمی: ${fa(r.purgedProofs)} مورد`);
      return qc.invalidateQueries({ queryKey: ['attendance'] });
    },
    onError: e => toast.error(e.message),
  });

  const badKey = form
    ? (Object.keys(RANGES) as (keyof AppSettings)[]).find(k => {
        const v = Number(form[k]);
        const [lo, hi] = RANGES[k]!;
        return !Number.isFinite(v) || v < lo || v > hi;
      })
    : undefined;
  const invalid = Boolean(badKey);

  if (!canEdit) {
    const s = admin.settings;
    const rows: [string, string][] = [
      ['سامانهٔ حضور و غیاب', s.enabled ? 'روشن' : 'خاموش'],
      ['الزام محدودهٔ مکانی', s.enforce ? 'اسکن بیرون از محدوده رد می‌شود' : 'فقط ثبت و علامت‌گذاری'],
      ['عکس یا فیلم حضور', s.proofRequired ? 'الزامی — بدون عکس/فیلم ثبت نمی‌شود' : 'اختیاری — برای جلوگیری از تقلب توصیه می‌شود'],
      ['حداکثر خطای مجاز موقعیت', `${fa(s.maxAccuracyM)} متر`],
      ['فاصلهٔ حداقل بین دو اسکن', `${fa(s.minIntervalSec)} ثانیه`],
      ['بستن خودکار نشست باز پس از', `${fa(s.autoCloseHours)} ساعت`],
      ['کنترل دستگاه', s.deviceBinding ? 'روشن — دستگاه جدید علامت می‌خورد' : 'خاموش'],
      ['نگهداری مختصات خام', `${fa(s.retentionDays)} روز`],
      ['پنجرهٔ ارسال آفلاین', `${fa(s.lateSyncHours)} ساعت`],
    ];
    return (
      <Card>
        <p className="mb-3 text-caption text-muted-foreground">فقط مدیر سیستم می‌تواند این تنظیمات را تغییر دهد؛ مقادیر فعلی:</p>
        <dl className="divide-y">
          {rows.map(([k, v]) => (
            <div key={k} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm">
              <dt className="text-muted-foreground">{k}</dt>
              <dd className="font-semibold">{v}</dd>
            </div>
          ))}
        </dl>
      </Card>
    );
  }

  if (q.isLoading) return <LoadingSkeleton />;
  if (q.isError) return <ErrorState message={q.error.message} onRetry={() => void q.refetch()} />;
  if (!form) return null;

  const num = (k: keyof AppSettings, label: string, hint: string) => (
    <label className="block rounded-2xl border border-border/70 bg-card p-4 shadow-sm">
      <span className="text-sm font-semibold">{label}</span>
      <span className="mt-0.5 block text-xs leading-6 text-muted-foreground">{hint}</span>
      <Input
        type="number"
        inputMode="numeric"
        value={String(form[k] as number)}
        onChange={e => setForm({ ...form, [k]: Number(e.target.value) })}
        aria-label={label}
        className={`mt-2 h-12 rounded-2xl border shadow-sm focus-visible:ring-2 focus-visible:ring-primary/30 ${badKey === k ? 'border-destructive' : 'border-input'}`}
      />
      {badKey === k && (
        <span role="alert" className="mt-1 block text-xs font-semibold text-destructive">
          مقدار باید بین {fa(RANGES[k]![0])} و {fa(RANGES[k]![1])} باشد.
        </span>
      )}
    </label>
  );
  const toggle = (k: keyof AppSettings, label: string, hint: string) => (
    <label className="flex items-start justify-between gap-4 rounded-2xl border border-border/70 bg-card p-4 shadow-sm">
      <span>
        <span className="text-sm font-semibold">{label}</span>
        <span className="mt-0.5 block text-xs leading-6 text-muted-foreground">{hint}</span>
      </span>
      <Switch checked={Boolean(form[k])} onCheckedChange={v => setForm({ ...form, [k]: v })} aria-label={label} />
    </label>
  );

  const dirty = Boolean(q.data && form && JSON.stringify(form) !== JSON.stringify(q.data));

  return (
    <div className="space-y-3">
      <label className="flex items-start justify-between gap-4 rounded-2xl border border-border/70 bg-card p-4 shadow-sm">
        <span>
          <span className="text-sm font-semibold">سامانهٔ حضور و غیاب فعال باشد</span>
          <span className="mt-0.5 block text-xs leading-6 text-muted-foreground">با تغییر این کلید بلافاصله ذخیره می‌شود. تا وقتی خاموش است، دکمهٔ ثبت حضور و اسکن QR کار نمی‌کند. پیش‌فرض: خاموش.</span>
          {toggleEnabled.isPending && <span className="mt-1 block text-xs font-semibold text-muted-foreground">در حال ذخیره…</span>}
        </span>
        <Switch
          checked={Boolean(form.attendanceEnabled)}
          disabled={toggleEnabled.isPending}
          onCheckedChange={v => toggleEnabled.mutate(v)}
          aria-label="سامانهٔ حضور و غیاب فعال باشد"
        />
      </label>
      {toggle('attendanceEnforceGeofence', 'الزام محدودهٔ مکانی (رد اسکن بیرون از محدوده)', 'روشن: اسکنی که خارج از محدودهٔ محل باشد با پیام فاصله رد می‌شود. خاموش: فقط ثبت می‌شود و علامت «خارج محدوده» می‌خورد. پیش‌فرض: روشن.')}
      {num('attendanceMaxAccuracyM', 'حداکثر خطای مجاز موقعیت (متر)', 'اگر دقت GPS از این بدتر باشد، «دقت پایین» علامت می‌خورد یا رد می‌شود. ۱۰ تا ۱۰۰۰؛ پیش‌فرض ۱۰۰.')}
      {num('attendanceMinIntervalSec', 'فاصلهٔ حداقل بین دو اسکن (ثانیه)', 'اسکن تکراری در این فاصله ثبت دوباره نمی‌کند (idempotent). ۱۰ تا ۳۶۰۰؛ پیش‌فرض ۶۰.')}
      {num('attendanceAutoCloseHours', 'بستن خودکار نشست باز پس از (ساعت)', 'نشستی که بدون خروج باز مانده، همراه با اطلاع‌رسانی به‌صورت خودکار بسته می‌شود. ۱ تا ۴۸؛ پیش‌فرض ۱۴.')}
      {toggle('attendanceProofRequired', 'ارسال عکس یا فیلم هنگام ثبت حضور الزامی باشد', 'روشن: بدون عکس یا فیلم، اسکن QR ثبت نمی‌شود (سه‌گانهٔ ضدتقلب: موقعیت مکانی + QR محل + عکس/فیلم). خاموش: اختیاری است. پیش‌فرض: خاموش.')}
      {toggle('attendanceDeviceBinding', 'کنترل دستگاه (شناسهٔ مرورگر)', 'روشن: اولین دستگاه هر کاربر «در انتظار تأیید» است و دستگاه جدید یا دستگاه مشترک بین چند نفر علامت مشکوک می‌خورد. پیش‌فرض: روشن.')}
      {num('attendanceRetentionDays', 'نگهداری مختصات خام (روز)', 'پس از این مدت فقط داخل/خارج محدوده و فاصله می‌ماند و مختصات خام پاک می‌شود. ۳۰ تا ۳۶۵۰؛ پیش‌فرض ۳۶۵.')}
      {num('attendanceLateSyncHours', 'پنجرهٔ ارسال آفلاین (ساعت)', 'اسکن‌هایی که آفلاین ثبت و بعد ارسال می‌شوند تا این مدت با وضعیت «همگام‌سازی با تأخیر» پذیرفته می‌شوند. ۱ تا ۱۶۸؛ پیش‌فرض ۲۴.')}

      <Button onClick={() => save.mutate(form)} disabled={invalid || save.isPending || !q.data} className="h-[52px] w-full rounded-2xl text-base">
        <Save aria-hidden className="h-5 w-5" /> ذخیرهٔ تنظیمات حضور و غیاب
      </Button>

      {dirty && (
        <div className="sticky bottom-[calc(env(safe-area-inset-bottom)+5.5rem)] z-20 lg:bottom-4">
          <div className="flex items-center justify-between gap-3 rounded-2xl border border-primary/30 bg-card/95 p-3 shadow-lg backdrop-blur">
            <span className="text-sm font-semibold">تغییرات ذخیره‌نشده دارید</span>
            <Button onClick={() => save.mutate(form)} disabled={invalid || save.isPending} className="h-[52px] shrink-0 rounded-2xl px-5 text-base">
              <Save aria-hidden className="h-5 w-5" /> ذخیرهٔ تغییرات
            </Button>
          </div>
        </div>
      )}

      <Card>
        <span className="text-sm font-semibold">اجرای نگهداری الان</span>
        <span className="mt-0.5 block text-xs leading-6 text-muted-foreground">
          نشست‌های باز قدیمی را خودکار می‌بندد و مختصات خام و عکس/فیلم قدیمی‌تر از مدت نگهداری را پاک می‌کند (رکوردها حذف نمی‌شوند). روی سرور اشتراکی، اسکریپت <code dir="ltr">node scripts/attendance-maintenance.mjs</code> را هر ۱۰ دقیقه با cron اجرا کنید (راهنما در docs/ATTENDANCE.md).
        </span>
        <Button
          type="button"
          variant="outline"
          className="mt-2 h-[52px] rounded-2xl"
          disabled={maint.isPending}
          onClick={() =>
            ask({
              title: 'اجرای نگهداری حضور و غیاب؟',
              body: 'نشست‌های باز قدیمی‌تر از حد مجاز بسته می‌شوند (با اطلاع‌رسانی) و مختصات خام قدیمی پاک می‌شود؛ داخل/خارج و فاصله حفظ می‌شوند.',
              confirm: 'اجرا',
              onConfirm: () => maint.mutate(),
            })
          }
        >
          <Wrench aria-hidden className="h-4 w-4" /> {maint.isPending ? 'در حال اجرا…' : 'اجرای نگهداری الان'}
        </Button>
      </Card>
      {dialog}
    </div>
  );
}

import { createFileRoute } from '@tanstack/react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Archive, KeyRound, Save, SlidersHorizontal } from 'lucide-react';
import { cleanupSessions, runArchive } from '../../../lib/archive.functions';
import { useConfirm } from '../../../components/useConfirm';
import { Button } from '@project/components/ui/button';
import { Input } from '@project/components/ui/input';
import { Switch } from '@project/components/ui/switch';
import { getSystemSettings, saveSystemSettings } from '../../../lib/settings.functions';
import { setAttendanceEnabled } from '../../../lib/attendance.functions';
import { GEO_OPS, GEO_OP_NAMES, type AppSettings, type GeoOp } from '../../../lib/constants';
import { useSession } from '../../../lib/session';
import { fa } from '../../../lib/jalali';
import { BackHeader } from '../../../components/BackHeader';
import { RoleGate, ListSkeleton } from '../../../components/RoleGate';
import { Section } from '../../../components/ui-bits';
import { SAMPLE_BATCH_QR, SAMPLE_PACKAGE_QR, labelGeometry, qrLevelFor, qrMinSizeMm } from '../../../lib/qr-geometry';

export const Route = createFileRoute('/_app/more/settings')({
  component: () => (
    <RoleGate roles={['admin']}>
      <SettingsPage />
    </RoleGate>
  ),
});

function SettingsPage() {
  const { q } = useSession();
  const qc = useQueryClient();
  const query = useQuery({ queryKey: ['settings'], queryFn: () => getSystemSettings({ data: { token: q.token } }) });
  const [form, setForm] = useState<AppSettings | null>(null);
  useEffect(() => {
    if (query.data && !form) setForm(query.data);
  }, [query.data, form]);

  const save = useMutation({
    mutationFn: (s: AppSettings) => saveSystemSettings({ data: { token: q.token, settings: s } }),
    onSuccess: () => {
      toast.success('تنظیمات ذخیره شد');
      return qc.invalidateQueries();
    },
    onError: e => toast.error(e.message),
  });

  // The attendance master switch saves the moment it is flipped (the rest of the form still uses «ذخیرهٔ تنظیمات»).
  const toggleEnabled = useMutation({
    mutationFn: (enabled: boolean) => setAttendanceEnabled({ data: { token: q.token, enabled } }),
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

  if (!form) return <ListSkeleton />;

  const num = (k: keyof AppSettings, label: string, hint: string) => (
    <label className="block rounded-2xl border border-border/70 bg-card shadow-sm p-4">
      <span className="text-sm font-semibold">{label}</span>
      <span className="mt-0.5 block text-xs leading-6 text-muted-foreground">{hint}</span>
      <Input
        type="number"
        inputMode="numeric"
        value={String(form[k] as number)}
        onChange={e => setForm({ ...form, [k]: Number(e.target.value) })}
        className="mt-2 h-12 rounded-2xl border border-input shadow-sm focus-visible:ring-2 focus-visible:ring-primary/30"
        aria-label={label}
      />
    </label>
  );
  const toggle = (k: keyof AppSettings, label: string, hint: string, onToggle?: (v: boolean) => void) => (
    <label className="flex items-start justify-between gap-4 rounded-2xl border border-border/70 bg-card shadow-sm p-4">
      <span>
        <span className="text-sm font-semibold">{label}</span>
        <span className="mt-0.5 block text-xs leading-6 text-muted-foreground">{hint}</span>
      </span>
      <Switch
        checked={Boolean(form[k])}
        disabled={Boolean(onToggle) && toggleEnabled.isPending}
        onCheckedChange={v => (onToggle ? onToggle(v) : setForm({ ...form, [k]: v }))}
        aria-label={label}
      />
    </label>
  );

  const opOn = (op: GeoOp) => form.geoOps.includes(op);
  const toggleOp = (op: GeoOp) =>
    setForm({ ...form, geoOps: opOn(op) ? form.geoOps.filter(o => o !== op) : [...form.geoOps, op] });

  const invalid =
    !Number.isFinite(form.nearDays) ||
    !Number.isFinite(form.criticalDays) ||
    form.criticalDays > form.nearDays ||
    !Number.isFinite(form.unconfirmedBoxDays) ||
    !Number.isFinite(form.geoAccuracyM) ||
    !Number.isFinite(form.labelWidthMm) ||
    !Number.isFinite(form.labelHeightMm) ||
    !Number.isFinite(form.labelColumns) ||
    !Number.isFinite(form.labelRows) ||
    !Number.isFinite(form.labelMarginMm) ||
    !Number.isFinite(form.labelFontPx) ||
    !Number.isFinite(form.labelQrMm) ||
    form.labelRows < 1 ||
    form.labelRows > 20 ||
    form.labelColumns < 1 ||
    form.labelColumns > 8 ||
    form.labelMarginMm < 0 ||
    form.labelMarginMm > 25 ||
    form.labelFontPx < 6 ||
    form.labelFontPx > 16 ||
    form.labelQrMm < 0 ||
    form.labelQrMm > 80 ||
    !Number.isFinite(form.attendanceMaxAccuracyM) || form.attendanceMaxAccuracyM < 10 || form.attendanceMaxAccuracyM > 1000 ||
    !Number.isFinite(form.attendanceMinIntervalSec) || form.attendanceMinIntervalSec < 10 || form.attendanceMinIntervalSec > 3600 ||
    !Number.isFinite(form.attendanceAutoCloseHours) || form.attendanceAutoCloseHours < 1 || form.attendanceAutoCloseHours > 48 ||
    !Number.isFinite(form.attendanceRetentionDays) || form.attendanceRetentionDays < 30 || form.attendanceRetentionDays > 3650 ||
    !Number.isFinite(form.attendanceLateSyncHours) || form.attendanceLateSyncHours < 1 || form.attendanceLateSyncHours > 168 ||
    ((form.geoEnforce || form.geoRecord) && !form.geoOps.length);

  return (
    <div>
      <BackHeader title="تنظیمات سیستم" subtitle="آستانه‌ها، تاییدها و موقعیت مکانی" />
      <div className="space-y-3">
        <Section title="انقضا و انبار">
          {num('nearDays', 'آستانهٔ نزدیک انقضا (روز)', 'بسته‌ای که کمتر از این مانده «نزدیک انقضا» نمایش داده می‌شود. پیش‌فرض ۹۰.')}
          {num('criticalDays', 'آستانهٔ انقضای بحرانی (روز)', 'برای شمارش «بحرانی» در داشبورد. پیش‌فرض ۳۰ و نباید از آستانهٔ نزدیک انقضا بزرگ‌تر باشد.')}
          {num('unconfirmedBoxDays', 'جعبهٔ تاییدنشده پس از (روز)', 'جعبه‌ای که این‌قدر ارسال شده و دریافت نشده باشد هشدار می‌دهد. پیش‌فرض ۷.')}
          {toggle('disposeNeedsApproval', 'تایید مدیر برای معدوم‌سازی', 'روشن شود فقط مدیر می‌تواند معدوم‌سازی ثبت کند. پیش‌فرض خاموش.')}
          {toggle('showStockValue', 'نمایش ارزش موجودی', 'ستون ارزش (تعداد × قیمت واحد دارو) در صفحهٔ موجودی. پیش‌فرض خاموش.')}
        </Section>

        <Section title="موقعیت مکانی (Geofence)">
          <div className="flex flex-wrap gap-2 rounded-2xl border border-border/70 bg-card shadow-sm p-4">
            <span className="w-full text-sm font-semibold">حالت آماده</span>
            <Button type="button" variant="outline" className="rounded-xl" onClick={() => setForm({ ...form, geoRecord: true, geoEnforce: false })}>ملایم: فقط ثبت و علامت</Button>
            <Button type="button" variant="outline" className="rounded-xl" onClick={() => setForm({ ...form, geoRecord: true, geoEnforce: true, geoOps: form.geoOps.includes('use') ? form.geoOps : [...form.geoOps, 'use'] })}>متوسط: مصرف خارج از محدوده رد شود</Button>
            <span className="w-full text-xs leading-6 text-muted-foreground">الزام فقط برای نقش‌هایی اعمال می‌شود که در «نقش‌ها» تیک «ملزم به محدوده» دارند (کاربران بدون نقش سفارشی، طبق همین تنظیم).</span>
          </div>
          {toggle('geoRecord', 'ثبت موقعیت مکانی هنگام عملیات', 'مختصات، دقت و زمانِ لحظهٔ عملیات کنار رکورد عملیات ذخیره می‌شود؛ ردیابی دائمی نیست.')}
          {toggle('geoEnforce', 'الزام انجام عملیات داخل محدوده', 'خارج از محدوده، ثبت عملیات رد می‌شود؛ مشاهده آزاد می‌ماند.')}
          <div className="rounded-2xl border border-border/70 bg-card shadow-sm p-4">
            <span className="text-sm font-semibold">عملیات مشمول</span>
            <span className="mt-0.5 block text-xs leading-6 text-muted-foreground">
              فقط عملیات انتخاب‌شده مشمول این قاعده می‌شوند. فعلاً «مصرف» روی سرور اعمال می‌شود؛ بقیه در فازهای بعد اضافه می‌شوند.
            </span>
            <div className="mt-2 flex flex-wrap gap-2">
              {GEO_OPS.map(op => (
                <button
                  key={op}
                  type="button"
                  aria-pressed={opOn(op)}
                  onClick={() => toggleOp(op)}
                  className={`rounded-full border px-3 py-1.5 text-sm font-semibold transition ${opOn(op) ? 'border-primary bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground'}`}
                >
                  {GEO_OP_NAMES[op]}
                </button>
              ))}
            </div>
            {(form.geoEnforce || form.geoRecord) && !form.geoOps.length && (
              <p className="mt-2 text-xs font-semibold text-destructive">حداقل یک عملیات را انتخاب کنید.</p>
            )}
          </div>
          {num('geoAccuracyM', 'آستانهٔ دقت موقعیت (متر)', 'دقت بدتر از این مقدار رد یا درخواست تلاش مجدد می‌شود. پیش‌فرض ۱۵۰ متر.')}
          {toggle('geoAllowException', 'ثبت استثنا با ذکر علت', 'وقتی GPS در دسترس نبود یا خارج از محدوده بودیم، کاربر می‌تواند با علت استثنا ثبت کند (در لاگ ممیزی).')}
          {toggle('geoAdminExempt', 'معافیت نقش مدیر از الزام', 'روشن باشد مدیر از الزام داخل محدوده معاف است (ثبت موقعیت در صورت وجود انجام می‌شود).')}
        </Section>

        <Section title="حضور و غیاب">
          {toggle('attendanceEnabled', 'سامانهٔ حضور و غیاب فعال باشد', 'با تغییر این کلید بلافاصله ذخیره می‌شود؛ وقتی روشن باشد، کارکنان نقش‌های «مشمول حضور» دکمهٔ ثبت حضور و صفحهٔ «حضور» را می‌بینند و مدیر بخش «حضور و غیاب» را در گزارش‌ها و منو دارد. پیش‌فرض خاموش.', v => toggleEnabled.mutate(v))}
          {toggle('attendanceEnforceGeofence', 'الزام داخل محدودهٔ نقطهٔ حضور', 'روشن: اسکن خارج از محدودهٔ نقطه رد می‌شود. خاموش (حالت ثبت و علامت): حضور ثبت می‌شود اما با برچسب «خارج از محدوده» برای بررسی مدیر می‌رود.')}
          {num('attendanceMaxAccuracyM', 'حداکثر خطای مجاز GPS (متر)', 'دقت بدتر از این مقدار (accuracy بزرگ‌تر) به‌عنوان «دقت کم» علامت می‌خورد و در حالت الزام رد می‌شود. بین ۱۰ تا ۱۰۰۰؛ پیش‌فرض ۱۰۰.')}
          {num('attendanceMinIntervalSec', 'فاصلهٔ حداقل بین دو اسکن (ثانیه)', 'اسکن تکراری در این فاصلهٔ کوتاه دوباره ثبت نمی‌شود و همان نتیجهٔ قبلی برگردانده می‌شود. بین ۱۰ تا ۳۶۰۰؛ پیش‌فرض ۶۰.')}
          {num('attendanceAutoCloseHours', 'بستن خودکار نشست باز پس از (ساعت)', 'نشست حضوری که خروجش ثبت نشده، بعد از این مدت روی همان ساعت ورود بسته می‌شود (خروج نسیه/فراموش‌شده). بین ۱ تا ۴۸؛ پیش‌فرض ۱۴.')}
          {toggle('attendanceDeviceBinding', 'بررسی اتصال دستگاه', 'روشن: دستگاه جدید، دستگاه مشترک بین چند نفر و جابه‌جایی غیرممکن GPS با برچسب مشکوک برای بررسی مدیر ثبت می‌شوند.')}
          {num('attendanceRetentionDays', 'مدت نگهداری مختصات خام (روز)', 'پس از این مدت، مختصات دقیق (lat/lng/clientAt) از رویدادهای قدیمی پاک می‌شود و فقط داخل/فاصله و وضعیت می‌ماند. بین ۳۰ تا ۳۶۵۰؛ پیش‌فرض ۳۶۵.')}
          {num('attendanceLateSyncHours', 'پنجرهٔ همگام‌سازی آفلاین (ساعت)', 'اسکنی که بدون اینترنت در گوشی ذخیره شده، تا این مدت پس از وقوع با وضعیت «همگام‌سازی دیرهنگام» پذیرفته می‌شود. بین ۱ تا ۱۶۸؛ پیش‌فرض ۲۴.')}
        </Section>

        <Section title="برچسب QR">
          {num('labelWidthMm', 'عرض برچسب (میلی‌متر)', 'برای چاپگر برچسب. پیش‌فرض ۵۰.')}
          {num('labelHeightMm', 'ارتفاع برچسب (میلی‌متر)', 'پیش‌فرض ۳۰.')}
          {num('labelColumns', 'تعداد ستون در چاپ A4', 'پیش‌فرض ۴؛ بین ۱ تا ۸.')}
          {num('labelRows', 'تعداد ردیف در چاپ A4', 'پیش‌فرض ۸؛ بین ۱ تا ۲۰. هر صفحهٔ A4 به اندازهٔ ستون × ردیف برچسب دارد.')}
          {num('labelMarginMm', 'حاشیهٔ صفحهٔ A4 (میلی‌متر)', 'پیش‌فرض ۶؛ بین ۰ تا ۲۵.')}
          {num('labelFontPx', 'اندازهٔ قلم برچسب (پیکسل)', 'بین ۶ تا ۱۶؛ پیش‌فرض ۱۰.')}
          {num('labelQrMm', 'اندازهٔ QR (میلی‌متر)', 'صفر یعنی خودکار از روی اندازهٔ برچسب و چیدمان A4. اگر بزرگ‌تر از فضای موجود باشد، خودکار به بزرگ‌ترین اندازهٔ ممکن کاهش می‌یابد و هشدار نشان داده می‌شود.')}
          {toggle('labelShowItem', 'نمایش نام دارو روی برچسب', 'نام دارو در هر دو برچسب بسته و بچ چاپ می‌شود.')}
          {toggle('labelShowManufacturer', 'نمایش شرکت سازنده روی برچسب', 'نام برند دارو زیر نام دارو چاپ می‌شود.')}
          {toggle('labelShowBatch', 'نمایش شمارهٔ بچ روی برچسب', 'شمارهٔ بچ در هر دو برچسب بسته و بچ چاپ می‌شود.')}
          {toggle('labelShowExpiry', 'نمایش تاریخ انقضا روی برچسب', 'تاریخ انقضای شمسی روی برچسب چاپ می‌شود.')}
          {toggle('labelShowManual', 'نمایش کد دستی روی برچسب', 'کد دستی کنار QR بسته چاپ می‌شود.')}
          <LabelSizeHint w={form.labelWidthMm} h={form.labelHeightMm} columns={form.labelColumns} rows={form.labelRows} margin={form.labelMarginMm} qrMm={form.labelQrMm} fontPx={form.labelFontPx} />
        </Section>

        <Section title="فیلم مصرف و آرشیو">
          {toggle('videoRequired', 'ضبط فیلم مصرف اجباری باشد', 'اگر روشن باشد، ثبت مصرف بدون فیلم کوتاه ممکن نیست (هم در صفحه و هم در سرور) و فیلم همراه خود رکورد مصرف ذخیره می‌شود. پیش‌فرض خاموش: فیلم اختیاری است.')}
          {num('videoMaxSec', 'حداکثر طول فیلم مصرف (ثانیه)', 'طول فیلم را کوتاه نگه دارید تا فضای سرور پر نشود. پیش‌فرض ۳۰.')}
          {num('videoKeepDays', 'مدت نگهداری فیلم‌ها (روز)', 'فیلم‌های قدیمی‌تر هنگام آرشیو پاک می‌شوند؛ خود رکورد مصرف می‌ماند. پیش‌فرض ۹۰.')}
          {num('archiveAfterDays', 'آرشیو رویدادهای قدیمی‌تر از (روز)', 'لاگ و رویدادهای بسته‌های مصرف‌شده/معدوم به جدول آرشیو منتقل می‌شوند تا جدول‌های اصلی سبک بمانند. پیش‌فرض ۳۶۵.')}
          <ArchiveNow />
          <CleanupSessions />
        </Section>

        <Button
          onClick={() => save.mutate(form)}
          disabled={save.isPending || invalid || !query.data}
          className="h-[52px] w-full rounded-2xl text-base"
        >
          <Save className="h-5 w-5" /> ذخیرهٔ تنظیمات
        </Button>
        {query.data && JSON.stringify(form) !== JSON.stringify(query.data) && (
          <div className="sticky bottom-[calc(env(safe-area-inset-bottom)+5.5rem)] z-20 lg:bottom-4">
            <div className="flex items-center justify-between gap-3 rounded-2xl border border-primary/30 bg-card/95 p-3 shadow-lg backdrop-blur">
              <span className="text-sm font-semibold">تغییرات ذخیره‌نشده دارید</span>
              <Button onClick={() => save.mutate(form)} disabled={save.isPending || invalid} className="h-[52px] shrink-0 rounded-2xl px-5 text-base">
                <Save className="h-5 w-5" /> ذخیرهٔ تغییرات
              </Button>
            </div>
          </div>
        )}
        <p className="pb-4 flex items-center gap-1.5 text-center text-xs text-muted-foreground">
          <SlidersHorizontal className="h-3.5 w-3.5" /> تغییرات در لاگ ممیزی ثبت می‌شود · {fa(form.nearDays)}/{fa(form.criticalDays)} روز انقضا
        </p>
      </div>
    </div>
  );
}

/** A4 — live size preview: warns right in the settings when the chosen label size makes the QR too small to scan. */
function LabelSizeHint({ w, h, columns, rows, margin, qrMm, fontPx }: { w: number; h: number; columns: number; rows: number; margin: number; qrMm: number; fontPx: number }) {
  const mm = (v: number) => fa(String(v).replace('.', '٫'));
  const gRoll = labelGeometry('roll', w, h, columns, { qrMm });
  const gA4 = labelGeometry('a4', w, h, columns, { rows, marginMm: margin, qrMm });
  const needFor = (side: number) => Math.max(qrMinSizeMm(SAMPLE_PACKAGE_QR, qrLevelFor(side)), qrMinSizeMm(SAMPLE_BATCH_QR, qrLevelFor(side)));
  const needRoll = needFor(gRoll.side);
  const needA4 = needFor(gA4.side);
  const badRoll = gRoll.side + 0.05 < needRoll;
  const badA4 = gA4.side + 0.05 < needA4;
  const clamped = qrMm > 0 && (qrMm > gRoll.maxSide + 0.05 || qrMm > gA4.maxSide + 0.05);
  const warn = badRoll || badA4 || clamped;
  return (
    <div role={warn ? 'alert' : 'status'} className={`rounded-2xl border p-4 text-xs leading-6 shadow-sm ${warn ? 'border-amber-300 bg-amber-50 text-amber-950' : 'border-border/70 bg-card text-muted-foreground'}`}>
      <b className="block text-sm text-foreground">اندازهٔ QR در این تنظیمات (پیش‌نمایش)</b>
      برچسب {fa(w)}×{fa(h)} میلی‌متر: مربع QR {mm(gRoll.side)} میلی‌متر (حداقل لازم برای کد بچ {mm(needRoll)} میلی‌متر) · چاپ A4 با {fa(columns)} ستون، {fa(rows)} ردیف و حاشیهٔ {fa(margin)} میلی‌متر: خانهٔ {mm(gA4.colW)}×{mm(gA4.rowH)} میلی‌متر، مربع QR {mm(gA4.side)} میلی‌متر (حداقل لازم {mm(needA4)} میلی‌متر) · قلم {fa(fontPx)} پیکسل.
      {clamped && <span className="mt-1 block font-semibold text-amber-900">اندازهٔ QR انتخابی ({mm(qrMm)} میلی‌متر) در این چیدمان جا نمی‌شود و به {mm(Math.min(gRoll.side, gA4.side))} میلی‌متر کاهش می‌یابد.</span>}
      {(badRoll || badA4) && <span className="mt-1 block font-semibold text-amber-900">در این اندازه ممکن است خوانده نشود (هر خانهٔ QR حداقل ۰٫۴ میلی‌متر)؛ اندازهٔ برچسب یا QR را بزرگ‌تر، یا ستون/ردیف A4 را کم کنید.</span>}
    </div>
  );
}


function ArchiveNow() {
  const { q } = useSession();
  const [dialog, ask] = useConfirm();
  const run = useMutation({
    mutationFn: () => runArchive({ data: { token: q.token } }),
    onSuccess: r => toast.success(`آرشیو شد: ${fa(r.events)} رویداد، ${fa(r.logs)} لاگ؛ ${fa(r.videos)} فیلم قدیمی پاک شد`),
    onError: e => toast.error(e.message),
  });
  return (
    <div className="rounded-2xl border border-border/70 bg-card shadow-sm p-4">
      <span className="text-sm font-semibold">اجرای آرشیو</span>
      <span className="mt-0.5 block text-xs leading-6 text-muted-foreground">ابتدا تنظیمات را ذخیره کنید. داده حذف نمی‌شود، فقط به آرشیو منتقل می‌شود (به‌جز فیلم‌های منقضی).</span>
      <Button type="button" variant="outline" className="mt-2 h-11 rounded-xl" disabled={run.isPending} onClick={() => ask({ title: 'اجرای آرشیو', body: 'رویدادهای قدیمی به آرشیو منتقل و فیلم‌های منقضی پاک می‌شوند. ادامه می‌دهید؟', confirm: 'اجرا', onConfirm: () => run.mutate() })}>
        <Archive className="h-4 w-4" /> {run.isPending ? 'در حال آرشیو…' : 'آرشیو الان'}
      </Button>
      {dialog}
    </div>
  );
}

function CleanupSessions() {
  const { q } = useSession();
  const run = useMutation({
    mutationFn: () => cleanupSessions({ data: { token: q.token } }),
    onSuccess: r => toast.success(`پاک شد: ${fa(r.sessions)} نشست، ${fa(r.codes)} کد ورود و ${fa(r.attempts)} سابقهٔ تلاش ورود`),
    onError: e => toast.error(e.message),
  });
  return (
    <div className="rounded-2xl border border-border/70 bg-card shadow-sm p-4">
      <span className="text-sm font-semibold">پاک‌سازی نشست‌ها</span>
      <span className="mt-0.5 block text-xs leading-6 text-muted-foreground">نشست‌ها و کدهای ورودی که بیش از ۷ روز از انقضایشان گذشته پاک می‌شوند. کسی از حساب خارج نمی‌شود. این کار بعد از هر ورود موفق هم، حداکثر ساعتی یک بار، خودکار انجام می‌شود.</span>
      <Button type="button" variant="outline" className="mt-2 h-11 rounded-xl" disabled={run.isPending} onClick={() => run.mutate()}>
        <KeyRound className="h-4 w-4" /> {run.isPending ? 'در حال پاک‌سازی…' : 'پاک‌سازی نشست‌ها'}
      </Button>
    </div>
  );
}

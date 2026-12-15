import { createFileRoute } from '@tanstack/react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Save, SlidersHorizontal } from 'lucide-react';
import { Button } from '@project/components/ui/button';
import { Input } from '@project/components/ui/input';
import { Switch } from '@project/components/ui/switch';
import { getSystemSettings, saveSystemSettings } from '../../../lib/settings.functions';
import { GEO_OPS, GEO_OP_NAMES, type AppSettings, type GeoOp } from '../../../lib/constants';
import { useSession } from '../../../lib/session';
import { fa } from '../../../lib/jalali';
import { BackHeader } from '../../../components/BackHeader';
import { RoleGate, ListSkeleton } from '../../../components/RoleGate';
import { Section } from '../../../components/ui-bits';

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

  if (!form) return <ListSkeleton />;

  const num = (k: keyof AppSettings, label: string, hint: string) => (
    <label className="block rounded-[18px] border bg-card p-4">
      <span className="text-sm font-semibold">{label}</span>
      <span className="mt-0.5 block text-xs leading-6 text-muted-foreground">{hint}</span>
      <Input
        type="number"
        inputMode="numeric"
        value={String(form[k] as number)}
        onChange={e => setForm({ ...form, [k]: Number(e.target.value) })}
        className="mt-2 h-12 rounded-2xl border-[1.5px]"
        aria-label={label}
      />
    </label>
  );
  const toggle = (k: keyof AppSettings, label: string, hint: string) => (
    <label className="flex items-start justify-between gap-4 rounded-[18px] border bg-card p-4">
      <span>
        <span className="text-sm font-semibold">{label}</span>
        <span className="mt-0.5 block text-xs leading-6 text-muted-foreground">{hint}</span>
      </span>
      <Switch checked={Boolean(form[k])} onCheckedChange={v => setForm({ ...form, [k]: v })} aria-label={label} />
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
          {toggle('geoRecord', 'ثبت موقعیت مکانی هنگام عملیات', 'مختصات، دقت و زمانِ لحظهٔ عملیات کنار رکورد عملیات ذخیره می‌شود؛ ردیابی دائمی نیست.')}
          {toggle('geoEnforce', 'الزام انجام عملیات داخل محدوده', 'خارج از محدوده، ثبت عملیات رد می‌شود؛ مشاهده آزاد می‌ماند.')}
          <div className="rounded-[18px] border bg-card p-4">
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

        <Button
          onClick={() => save.mutate(form)}
          disabled={save.isPending || invalid || !query.data}
          className="h-[52px] w-full rounded-2xl text-base"
        >
          <Save className="h-5 w-5" /> ذخیرهٔ تنظیمات
        </Button>
        <p className="pb-4 flex items-center gap-1.5 text-center text-xs text-muted-foreground">
          <SlidersHorizontal className="h-3.5 w-3.5" /> تغییرات در لاگ ممیزی ثبت می‌شود · {fa(form.nearDays)}/{fa(form.criticalDays)} روز انقضا
        </p>
      </div>
    </div>
  );
}

import { createFileRoute, Link } from '@tanstack/react-router';
import { ArrowLeftRight, Boxes, ChevronLeft, MapPin, PackageCheck, Send, Syringe, Warehouse } from 'lucide-react';
import { BackHeader } from '../../../components/BackHeader';
import { Card, Section } from '../../../components/ui-bits';

export const Route = createFileRoute('/_app/more/guide')({ component: LocationsGuidePage });

const FLOW_ROWS: [string, string, string][] = [
  ['داخل یک گروه (والد و زیرمجموعه‌ها)', 'انتقال داخلی', 'اسکن و جابه‌جایی فوری؛ بدون جعبه و بدون تأیید'],
  ['بین دو گروه مختلف', 'ارسال جعبه ← دریافت جعبه', 'با بارنامه، تحویل‌گیرنده و شمارش زنده؛ موجودی با تأیید دریافت جابه‌جا می‌شود'],
  ['محل بدون والد (گروه تک‌عضوی)', 'فقط ارسال / دریافت با جعبه', 'انتقال داخلی ندارد'],
  ['درخواست دارو', 'از انبار مرکزی یا محل والد', 'سرور فقط همین دو منبع را می‌پذیرد'],
];

const COMPARE_ROWS: [string, string, string][] = [
  ['ماهیت', 'جابه‌جایی موجودی بین دو محل', 'خروج نهایی کالا از انبار'],
  ['وضعیت بسته', 'در مسیر، سپس «فعال» در مقصد', '«مصرف‌شده» و غیرقابل برگشت'],
  ['موجودی', 'با تأیید دریافت: کم از مبدأ، اضافه به مقصد', 'فقط از موجودی همان محل کم می‌شود'],
  ['اطلاعات ثبت‌شده', 'بارنامه، جعبه، فرستنده و گیرنده، مغایرت مفقود/ناقص', 'مصرف‌کننده، علت، محل مصرف، موقعیت مکانی، فیلم'],
  ['لاگ سیستم', 'رویداد ارسال، دریافت و مغایرت', 'رویداد مصرف'],
];

const EXAMPLES: { title: string; text: string }[] = [
  { title: 'انبار مرکزی + یخچال + قفسهٔ الف', text: 'هر سه یک گروه‌اند (والد: انبار مرکزی). جابه‌جایی بین یخچال و قفسه «انتقال داخلی» است.' },
  { title: 'انبار مرکزی + شعبهٔ شرق (بدون والد)', text: 'دو گروه جدا. ارسال از انبار مرکزی به شعبه با جعبه و بارنامه انجام می‌شود و تأیید دریافت در شعبه موجودی را منتقل می‌کند.' },
  { title: 'مزرعهٔ شمالی و مزرعهٔ جنوبی (هر دو بدون والد)', text: 'دو گروه تک‌عضوی؛ بین‌شان فقط «ارسال جعبه ← دریافت جعبه» ممکن است.' },
  { title: 'شعبه‌ای که زیرمجموعهٔ انبار مرکزی تعریف شود', text: 'عضو همان گروه می‌شود و انتقال داخلی با انبار مرکزی ممکن می‌شود؛ اگر این را نمی‌خواهید، والدش را خالی بگذارید.' },
];

/** C6/C7: the in-app version of docs/GUIDE-LOCATIONS.md — location groups and the flow of goods. */
function LocationsGuidePage() {
  return (
    <div>
      <BackHeader title="راهنمای محل‌ها و جریان کار" subtitle="گروه‌های محل، انتقال داخلی، ارسال و دریافت، و تفاوت آن‌ها با ثبت مصرف" />
      <div className="space-y-4">
        <Card className="space-y-2 text-sm leading-7">
          <h2 className="flex items-center gap-2 text-base font-extrabold"><Warehouse className="h-5 w-5 text-primary" /> گروه محل چیست؟</h2>
          <ul className="list-inside list-disc space-y-1 text-muted-foreground">
            <li>هر محل <b className="text-foreground">بدون والد</b> یک «ریشه» است.</li>
            <li>ریشه به‌همراه همهٔ محل‌هایی که والدشان آن ریشه است، یک <b className="text-foreground">گروه</b> می‌سازد؛ مثلاً انبار مرکزی با یخچال و قفسه‌هایش.</li>
            <li><b className="text-foreground">فقط یک سطح والد مجاز است</b>؛ محل زیرمجموعه خودش نمی‌تواند والدِ محل دیگری باشد و سرور والد غیرریشه را با خطای «والد نامعتبر است» رد می‌کند.</li>
            <li>محل بدون والد (و بدون زیرمجموعه) یک <b className="text-foreground">گروه تک‌عضوی</b> است؛ مثل شعبه یا مزرعه‌ای که مستقیم ثبت شده است.</li>
          </ul>
        </Card>

        <Section title="کدام روش برای کجا؟">
          <div role="region" aria-label="جدول روش‌های جابه‌جایی" tabIndex={0} className="overflow-x-auto rounded-2xl border border-border/80 bg-card shadow-sm">
            <table className="w-full min-w-[560px] text-xs">
              <thead className="bg-muted/70">
                <tr><th className="p-3 text-right font-semibold">حالت</th><th className="p-3 text-right font-semibold">روش جابه‌جایی</th><th className="p-3 text-right font-semibold">نکته</th></tr>
              </thead>
              <tbody>{FLOW_ROWS.map(r => <tr key={r[0]} className="border-t border-border/70">{r.map((c, i) => <td key={i} className="p-3 leading-6">{c}</td>)}</tr>)}</tbody>
            </table>
          </div>
        </Section>

        <Section title="انتقال داخلی و ارسال/دریافت">
          <div className="grid gap-3 sm:grid-cols-2">
            <Card className="space-y-2 text-sm leading-7">
              <h3 className="flex items-center gap-2 font-bold"><ArrowLeftRight className="h-4 w-4 text-primary" /> انتقال داخلی؛ فقط داخل یک گروه</h3>
              <ul className="list-inside list-disc space-y-1 text-muted-foreground">
                <li>در صفحهٔ «اسکن» ← «انتقال داخلی»؛ فقط بین اعضای یک گروه.</li>
                <li>بدون جعبه، بارنامه و تأیید تحویل‌گیرنده؛ اسکن و جابه‌جایی فوری.</li>
                <li>فقط بسته‌های «فعال» یا «فراخوان‌شده» همان محل؛ بستهٔ مصرف‌شده یا معدوم جابه‌جا نمی‌شود.</li>
                <li>مقصد خارج از گروه با خطای «مقصد انتقال داخلی نامعتبر است» رد می‌شود.</li>
              </ul>
            </Card>
            <Card className="space-y-2 text-sm leading-7">
              <h3 className="flex items-center gap-2 font-bold"><Send className="h-4 w-4 text-primary" /> ارسال و دریافت؛ بین دو گروه</h3>
              <ol className="list-inside list-decimal space-y-1 text-muted-foreground">
                <li>مبدأ در «خروج» ← «ارسال جعبه» بسته‌ها را می‌بندد، بارنامه می‌گیرد و چاپ می‌کند.</li>
                <li>مقصد در «ورود کالا» ← «دریافت جعبه» جعبه‌های «در راه» را با شمارش زنده (تکی یا گروهی) تأیید می‌کند.</li>
                <li>موجودی فقط با تأیید دریافت از مبدأ کم و به مقصد اضافه می‌شود.</li>
                <li>مغایرت شمارش با بارنامه به‌صورت «مفقود/ناقص» ثبت می‌شود.</li>
                <li>روی یک بسته فقط یک ارسال هم‌زمان موفق می‌شود؛ بقیه با تعارض رد می‌شوند.</li>
              </ol>
            </Card>
          </div>
        </Section>

        <Section title="تفاوت ارسال/دریافت با ثبت مصرف">
          <div role="region" aria-label="جدول مقایسهٔ ارسال/دریافت و ثبت مصرف" tabIndex={0} className="overflow-x-auto rounded-2xl border border-border/80 bg-card shadow-sm">
            <table className="w-full min-w-[560px] text-xs">
              <thead className="bg-muted/70">
                <tr><th className="p-3 text-right font-semibold">موضوع</th><th className="p-3 text-right font-semibold"><PackageCheck className="mb-0.5 inline h-4 w-4" /> ارسال ← دریافت</th><th className="p-3 text-right font-semibold"><Syringe className="mb-0.5 inline h-4 w-4" /> ثبت مصرف</th></tr>
              </thead>
              <tbody>{COMPARE_ROWS.map(r => <tr key={r[0]} className="border-t border-border/70">{r.map((c, i) => <td key={i} className="p-3 leading-6">{i === 0 ? <b>{c}</b> : c}</td>)}</tr>)}</tbody>
            </table>
          </div>
          <p className="mt-3 rounded-2xl bg-secondary px-4 py-3 text-sm leading-7 text-secondary-foreground">
            اگر دارو در محل دیگری (مثلاً مزرعه) مصرف می‌شود، ابتدا با «ارسال جعبه» بفرستید، تحویل‌گیرنده دریافت را تأیید کند، سپس در همان مقصد «ثبت مصرف» انجام شود. «ثبت مصرف» در مبدأ یعنی مصرف در همان‌جا و بسته را از چرخه خارج می‌کند.
          </p>
        </Section>

        <Section title="مثال‌ها">
          <div className="grid gap-3 sm:grid-cols-2">
            {EXAMPLES.map(e => (
              <Card key={e.title} className="space-y-1 text-sm leading-7">
                <h3 className="flex items-center gap-2 font-bold"><Boxes className="h-4 w-4 shrink-0 text-primary" /> {e.title}</h3>
                <p className="text-muted-foreground">{e.text}</p>
              </Card>
            ))}
          </div>
        </Section>

        <Section title="محدودهٔ مکانی (Geofence)">
          <Card className="space-y-2 text-sm leading-7">
            <h3 className="flex items-center gap-2 font-bold"><MapPin className="h-4 w-4 text-primary" /> روی هر محل جداگانه تعریف می‌شود</h3>
            <ul className="list-inside list-disc space-y-1 text-muted-foreground">
              <li>دامپزشکی که چند مزرعه دارد، داخل محدودهٔ هر کدام مجاز است.</li>
              <li>حالت فعلی <b className="text-foreground">متوسط</b> است: «ثبت مصرف» خارج از محدوده رد می‌شود و بقیهٔ عملیات باز است.</li>
              <li>الزام به داخل محدوده فقط برای نقش‌هایی است که تیک «ملزم به محدوده» دارند.</li>
            </ul>
          </Card>
        </Section>
      </div>
      <Link to="/more" className="mt-6 inline-flex h-12 items-center gap-1 rounded-2xl border border-border/80 bg-card px-4 text-sm font-semibold shadow-sm">
        <ChevronLeft className="h-4 w-4" /> بازگشت به «بیشتر»
      </Link>
    </div>
  );
}

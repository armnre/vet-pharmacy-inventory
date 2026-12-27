import { Link } from '@tanstack/react-router';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@project/components/ui/collapsible';
import { BookOpen, ChevronDown, HelpCircle } from 'lucide-react';

const ROWS: [string, string, string][] = [
  ['داخل یک گروه (والد و زیرمجموعه‌ها)', 'انتقال داخلی: اسکن و جابه‌جایی فوری', 'بدون جعبه و بدون تأیید'],
  ['بین دو گروهٔ مختلف', 'ارسال جعبه ← دریافت جعبه', 'با بارنامه، تحویل‌گیرنده و شمارش زنده؛ موجودی با تأیید دریافت جابه‌جا می‌شود'],
  ['محل بدون والد (گروه تک‌عضوی)', 'فقط با جعبه کالا می‌گیرد یا می‌دهد', 'انتقال داخلی ندارد'],
  ['«ثبت مصرف»', 'خروج نهایی در همان محل', 'بسته «مصرف‌شده» می‌شود؛ مصرف‌کننده، علت، موقعیت و فیلم ثبت می‌شود'],
  ['درخواست دارو', 'از انبار مرکزی یا محل والد', 'سرور فقط همین دو منبع را می‌پذیرد'],
];

/** Short in-app explanation of what a location's parent changes; the full guide lives at /more/guide. */
export function LocationsGuide() {
  return (
    <Collapsible className="mb-3 rounded-2xl border border-border/70 bg-card shadow-sm">
      <CollapsibleTrigger className="flex w-full items-center gap-2 p-4 text-right text-sm font-semibold">
        <HelpCircle className="h-4 w-4 shrink-0 text-primary" /> راهنمای ساختار محل‌ها: والد چه اثری دارد؟
        <ChevronDown className="mr-auto h-4 w-4" />
      </CollapsibleTrigger>
      <CollapsibleContent className="space-y-3 px-4 pb-4 text-sm leading-7">
        <p className="text-muted-foreground">
          هر «والد» با زیرمجموعه‌هایش یک گروه است؛ مثلاً انبار مرکزی با یخچال و قفسه‌هایش. فقط یک سطح والد مجاز است: محل زیرمجموعه خودش نمی‌تواند والد باشد. محلی که والد ندارد گروه تک‌عضوی است. انتقال داخلی فقط داخل یک گروه ممکن است و بین دو گروه، کالا فقط با ارسال و دریافت جابه‌جا می‌شود. «ثبت مصرف» جابه‌جایی نیست؛ خروج نهایی کالا در همان محل است.
        </p>
        <div role="region" aria-label="جدول راهنمای محل‌ها" tabIndex={0} className="overflow-x-auto rounded-xl border">
          <table className="w-full min-w-[480px] text-xs">
            <thead className="bg-muted/70"><tr><th className="p-2 text-right">حالت</th><th className="p-2 text-right">روش جابه‌جایی</th><th className="p-2 text-right">نکته</th></tr></thead>
            <tbody>{ROWS.map(r => <tr key={r[0]} className="border-t">{r.map(c => <td key={c} className="p-2">{c}</td>)}</tr>)}</tbody>
          </table>
        </div>
        <Link to="/more/guide" className="inline-flex min-h-11 items-center gap-1.5 rounded-xl px-1 text-sm font-semibold text-primary underline">
          <BookOpen className="h-4 w-4" /> مشاهدهٔ راهنمای کامل محل‌ها و جریان کار
        </Link>
      </CollapsibleContent>
    </Collapsible>
  );
}

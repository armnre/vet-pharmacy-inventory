import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@project/components/ui/collapsible';
import { ChevronDown, HelpCircle } from 'lucide-react';

const ROWS: [string, string, string][] = [
  ['داخل یک خانواده (والد و زیرمجموعه‌ها)', 'انتقال داخلی: اسکن و جابه‌جایی فوری', 'بدون جعبه و بدون تایید'],
  ['بین دو خانوادهٔ مختلف', 'ارسال جعبه ← دریافت جعبه', 'با برچسب QR، تحویل‌گیرنده و شمارش زنده'],
  ['شعبه/مزرعهٔ بدون والد', 'فقط با جعبه کالا می‌گیرد یا می‌دهد', 'انتقال داخلی ندارد'],
  ['درخواست دارو', 'به انبار والد یا انبار مرکزی (انتخاب با کاربر)', 'والد پیش‌فرض است'],
];

/** Short in-app explanation of what a location's parent changes. */
export function LocationsGuide() {
  return (
    <Collapsible className="mb-3 rounded-2xl border border-border/70 bg-card shadow-sm">
      <CollapsibleTrigger className="flex w-full items-center gap-2 p-4 text-right text-sm font-semibold">
        <HelpCircle className="h-4 w-4 text-primary" /> راهنمای ساختار محل‌ها: والد چه اثری دارد؟
        <ChevronDown className="mr-auto h-4 w-4" />
      </CollapsibleTrigger>
      <CollapsibleContent className="space-y-3 px-4 pb-4 text-sm leading-7">
        <p className="text-muted-foreground">
          هر «والد» با زیرمجموعه‌هایش یک خانواده است؛ مثلاً انبار مرکزی با یخچال و قفسه‌هایش. فقط یک سطح والد مجاز است. زیرمجموعه‌ها موجودی جدا دارند ولی بینشان جابه‌جایی ساده است.
        </p>
        <div className="overflow-x-auto rounded-xl border">
          <table className="w-full min-w-[480px] text-xs">
            <thead className="bg-muted/70"><tr><th className="p-2 text-right">حالت</th><th className="p-2 text-right">روش جابه‌جایی</th><th className="p-2 text-right">نکته</th></tr></thead>
            <tbody>{ROWS.map(r => <tr key={r[0]} className="border-t">{r.map(c => <td key={c} className="p-2">{c}</td>)}</tr>)}</tbody>
          </table>
        </div>
        <p className="text-xs text-muted-foreground">با تایید دریافت جعبه، موجودی از مبدا کم و به مقصد اضافه می‌شود. محدودهٔ مکانی (Geofence) هم روی هر محل جداگانه تعریف می‌شود؛ دامپزشکی که چند مزرعه دارد، داخل محدودهٔ هر کدام مجاز است.</p>
      </CollapsibleContent>
    </Collapsible>
  );
}

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { toast } from 'sonner';
import { Trash2 } from 'lucide-react';
import { Button } from '@project/components/ui/button';
import { Input } from '@project/components/ui/input';
import { Textarea } from '@project/components/ui/textarea';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@project/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@project/components/ui/select';
import { listSuppliers, savePurchaseOrder } from '../../lib/procurement.functions';
import { getCatalog } from '../../lib/ops.functions';
import { useSession } from '../../lib/session';
import { dateToJalali, fa, jalaliToIso, jalaliToday, normDigits } from '../../lib/jalali';
import { JalaliPicker } from '../JalaliPicker';

export type PoDraft = { id?: string; supplierId: string; locationId: string; note: string; expectedDate: string; lines: { itemId: string; qty: number; unitPrice: number }[] };

const lab = 'mb-1 block text-xs font-semibold text-muted-foreground';

export function PoEditor({ draft, onClose }: { draft: PoDraft; onClose: () => void }) {
  const { q, me } = useSession();
  const qc = useQueryClient();
  const [f, setF] = useState(draft);
  const today = jalaliToday();
  const [hasDate, setHasDate] = useState(Boolean(draft.expectedDate));
  const [expDate, setExpDate] = useState<[number, number, number]>(() => (draft.expectedDate ? dateToJalali(new Date(`${draft.expectedDate.slice(0, 10)}T12:00:00Z`)) : [today[0], today[1], today[2]]));
  const sups = useQuery({ queryKey: ['suppliers'], queryFn: () => listSuppliers({ data: { token: q.token } }) });
  const items = useQuery({ queryKey: ['items', 'catalog'], queryFn: () => getCatalog({ data: { token: q.token } }) });
  const save = useMutation({
    mutationFn: () => savePurchaseOrder({ data: { token: q.token, ...f, expectedDate: hasDate ? jalaliToIso(...expDate) ?? '' : '' } }),
    onSuccess: () => {
      toast.success('سفارش خرید ذخیره شد');
      onClose();
      return qc.invalidateQueries({ queryKey: ['purchaseOrders'] });
    },
    onError: e => toast.error(e.message),
  });
  const setLine = (i: number, patch: Partial<PoDraft['lines'][number]>) => setF({ ...f, lines: f.lines.map((l, j) => (j === i ? { ...l, ...patch } : l)) });
  const addItem = (itemId: string) => {
    if (f.lines.some(l => l.itemId === itemId)) return;
    const it = items.data?.find(i => i.id === itemId);
    setF({ ...f, supplierId: f.supplierId || it?.supplierId || '', lines: [...f.lines, { itemId, qty: Math.max(it?.reorderQty ?? 1, 1), unitPrice: it?.unitPrice ?? 0 }] });
  };
  const errors = [!f.supplierId && 'تامین‌کننده را انتخاب کنید', !f.lines.length && 'حداقل یک قلم اضافه کنید', f.lines.some(l => l.qty < 1) && 'تعداد هر قلم حداقل ۱'].filter(Boolean) as string[];
  const num = (s: string) => Number(normDigits(s) || 0);
  const total = f.lines.reduce((t, l) => t + l.qty * l.unitPrice, 0);
  return (
    <Dialog open onOpenChange={v => !v && onClose()}>
      <DialogContent dir="rtl" className="max-h-[90dvh] w-[94%] max-w-lg overflow-y-auto rounded-3xl">
        <DialogHeader className="text-right sm:text-right"><DialogTitle>{f.id ? 'ویرایش سفارش خرید' : 'سفارش خرید جدید'}</DialogTitle></DialogHeader>
        <p className="text-xs leading-5 text-muted-foreground">سفارش خرید برای خرید از تأمین‌کنندهٔ بیرونی است (با قیمت و تاریخ تحویل). برای جابه‌جایی دارو بین محل‌های سامانه از «درخواست دارو» استفاده کنید.</p>
        <div className="space-y-2">
          <div>
            <label className={lab}>تأمین‌کننده</label>
            <Select value={f.supplierId || undefined} onValueChange={v => setF({ ...f, supplierId: v })}>
              <SelectTrigger aria-label="تأمین‌کننده" className="h-[52px] rounded-2xl"><SelectValue placeholder="انتخاب تأمین‌کننده…" /></SelectTrigger>
              <SelectContent dir="rtl">{(sups.data ?? []).filter(s => s.active).map(s => <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          <div>
            <label className={lab}>محل تحویل</label>
            <Select value={f.locationId} onValueChange={v => setF({ ...f, locationId: v })}>
              <SelectTrigger aria-label="محل تحویل" className="h-[52px] rounded-2xl"><SelectValue placeholder="محل تحویل" /></SelectTrigger>
              <SelectContent dir="rtl">{me.allowed.map(l => <SelectItem key={l.id} value={l.id}>{l.name}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          <div>
            <label className={lab}>اقلام سفارش ({fa(f.lines.length)})</label>
            <Select value="" onValueChange={addItem}>
              <SelectTrigger aria-label="افزودن دارو" className="h-[52px] rounded-2xl"><SelectValue placeholder="+ افزودن دارو" /></SelectTrigger>
              <SelectContent dir="rtl">{(items.data ?? []).filter(i => i.active && !f.lines.some(l => l.itemId === i.id)).map(i => <SelectItem key={i.id} value={i.id}>{i.name}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          {f.lines.length > 0 && (
            <div className="space-y-2">
              <div className="grid grid-cols-[1fr_5rem_7rem_3.25rem] items-center gap-2 px-1 text-xs font-semibold text-muted-foreground">
                <span>دارو</span><span className="text-center">تعداد</span><span className="text-center">قیمت واحد (تومان)</span><span />
              </div>
              {f.lines.map((l, i) => (
                <div key={l.itemId} className="grid grid-cols-[1fr_5rem_7rem_3.25rem] items-center gap-2 rounded-2xl border border-border/70 p-2">
                  <span className="min-w-0 truncate text-sm font-semibold">{items.data?.find(x => x.id === l.itemId)?.name ?? '—'}</span>
                  <Input aria-label="تعداد" className="h-[52px] rounded-2xl text-center" inputMode="numeric" value={String(l.qty)} onChange={e => setLine(i, { qty: num(e.target.value) })} />
                  <Input aria-label="قیمت واحد" className="h-[52px] rounded-2xl text-center" inputMode="numeric" value={String(l.unitPrice)} onChange={e => setLine(i, { unitPrice: num(e.target.value) })} />
                  <button type="button" aria-label="حذف" onClick={() => setF({ ...f, lines: f.lines.filter((_, j) => j !== i) })} className="grid h-[52px] w-[52px] place-items-center rounded-2xl text-destructive transition hover:bg-destructive/10"><Trash2 className="h-4 w-4" /></button>
                </div>
              ))}
              <div className="flex justify-between rounded-2xl bg-secondary/60 px-3 py-2 text-sm"><span>جمع سفارش</span><b>{fa(Math.round(total).toLocaleString('en-US'))} تومان</b></div>
            </div>
          )}
          <div className="rounded-2xl border border-border/70 p-3">
            <label className="flex min-h-[52px] items-center gap-2 text-sm font-semibold">
              <input type="checkbox" className="h-5 w-5 accent-[hsl(var(--primary))]" checked={hasDate} onChange={e => setHasDate(e.target.checked)} /> تاریخ تحویل موردانتظار (اختیاری)
            </label>
            {hasDate && <JalaliPicker value={expDate} onChange={setExpDate} years={[today[0], today[0] + 1, today[0] + 2]} />}
          </div>
          <div>
            <label className={lab} htmlFor="po-note">یادداشت</label>
            <Textarea id="po-note" className="rounded-2xl" placeholder="توضیح برای پیگیری سفارش (اختیاری)" value={f.note} onChange={e => setF({ ...f, note: e.target.value })} />
          </div>
          {errors.length > 0 && <p className="text-xs font-semibold text-destructive">{errors[0]}</p>}
          <Button className="h-[52px] w-full rounded-2xl" disabled={errors.length > 0 || save.isPending} onClick={() => save.mutate()}>{save.isPending ? 'در حال ذخیره…' : 'ذخیره پیش‌نویس'}</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

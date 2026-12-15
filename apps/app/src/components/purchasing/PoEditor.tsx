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
import { normDigits } from '../../lib/jalali';

export type PoDraft = { id?: string; supplierId: string; locationId: string; note: string; expectedDate: string; lines: { itemId: string; qty: number; unitPrice: number }[] };

export function PoEditor({ draft, onClose }: { draft: PoDraft; onClose: () => void }) {
  const { q, me } = useSession();
  const qc = useQueryClient();
  const [f, setF] = useState(draft);
  const sups = useQuery({ queryKey: ['suppliers'], queryFn: () => listSuppliers({ data: { token: q.token } }) });
  const items = useQuery({ queryKey: ['items', 'catalog'], queryFn: () => getCatalog({ data: { token: q.token } }) });
  const save = useMutation({
    mutationFn: () => savePurchaseOrder({ data: { token: q.token, ...f } }),
    onSuccess: () => {
      toast.success('سفارش ذخیره شد');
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
  return (
    <Dialog open onOpenChange={v => !v && onClose()}>
      <DialogContent dir="rtl" className="max-h-[90dvh] w-[94%] max-w-lg overflow-y-auto rounded-3xl">
        <DialogHeader className="text-right sm:text-right"><DialogTitle>{f.id ? 'ویرایش سفارش خرید' : 'سفارش خرید جدید'}</DialogTitle></DialogHeader>
        <div className="space-y-2">
          <Select value={f.supplierId || undefined} onValueChange={v => setF({ ...f, supplierId: v })}>
            <SelectTrigger className="h-[52px] rounded-2xl"><SelectValue placeholder="تامین‌کننده" /></SelectTrigger>
            <SelectContent dir="rtl">{(sups.data ?? []).filter(s => s.active).map(s => <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>)}</SelectContent>
          </Select>
          <Select value={f.locationId} onValueChange={v => setF({ ...f, locationId: v })}>
            <SelectTrigger className="h-[52px] rounded-2xl"><SelectValue placeholder="محل تحویل" /></SelectTrigger>
            <SelectContent dir="rtl">{me.allowed.map(l => <SelectItem key={l.id} value={l.id}>{l.name}</SelectItem>)}</SelectContent>
          </Select>
          <Select value="" onValueChange={addItem}>
            <SelectTrigger className="h-[52px] rounded-2xl"><SelectValue placeholder="+ افزودن دارو" /></SelectTrigger>
            <SelectContent dir="rtl">{(items.data ?? []).filter(i => i.active).map(i => <SelectItem key={i.id} value={i.id}>{i.name}</SelectItem>)}</SelectContent>
          </Select>
          {f.lines.map((l, i) => (
            <div key={l.itemId} className="flex items-center gap-2 rounded-2xl border p-2">
              <span className="min-w-0 flex-1 truncate text-sm font-semibold">{items.data?.find(x => x.id === l.itemId)?.name ?? '—'}</span>
              <Input aria-label="تعداد" className="h-10 w-20 rounded-xl" inputMode="numeric" value={String(l.qty)} onChange={e => setLine(i, { qty: num(e.target.value) })} />
              <Input aria-label="قیمت واحد" className="h-10 w-28 rounded-xl" inputMode="numeric" value={String(l.unitPrice)} onChange={e => setLine(i, { unitPrice: num(e.target.value) })} />
              <button aria-label="حذف" onClick={() => setF({ ...f, lines: f.lines.filter((_, j) => j !== i) })} className="grid h-10 w-10 place-items-center rounded-xl text-destructive"><Trash2 className="h-4 w-4" /></button>
            </div>
          ))}
          <Input className="h-[52px] rounded-2xl" dir="ltr" placeholder="تاریخ تحویل (YYYY-MM-DD، اختیاری)" value={f.expectedDate} onChange={e => setF({ ...f, expectedDate: normDigits(e.target.value).slice(0, 10) })} />
          <Textarea className="rounded-2xl" placeholder="یادداشت" value={f.note} onChange={e => setF({ ...f, note: e.target.value })} />
          {errors.length > 0 && <p className="text-xs text-destructive">{errors[0]}</p>}
          <Button className="h-[52px] w-full rounded-2xl" disabled={errors.length > 0 || save.isPending} onClick={() => save.mutate()}>ذخیره پیش‌نویس</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

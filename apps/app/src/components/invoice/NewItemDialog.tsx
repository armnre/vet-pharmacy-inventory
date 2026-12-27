import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Plus } from 'lucide-react';
import { Button } from '@project/components/ui/button';
import { Input } from '@project/components/ui/input';
import { Switch } from '@project/components/ui/switch';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@project/components/ui/dialog';
import { listManufacturers, listSuppliers, quickAddManufacturer } from '../../lib/procurement.functions';
import { useSession } from '../../lib/session';
import { normDigits } from '../../lib/jalali';

/**
 * Draft of a new catalog item created from inside goods receipt (B2).
 * Manufacturer (شرکت سازنده) is a required attribute of the item; supplier (تامین‌کننده) is only the default suggestion.
 */
export type NewItemDraft = {
  name: string;
  manufacturerId: string;
  form: string;
  strength: string;
  category: string;
  unit: string;
  minStock: string;
  withdrawalDays: string;
  storage: string;
  controlled: boolean;
  coldChain: boolean;
  supplierId: string;
};

export const emptyNewItemDraft = (supplierId = ''): NewItemDraft => ({
  name: '', manufacturerId: '', form: '', strength: '', category: '', unit: '', minStock: '', withdrawalDays: '', storage: '',
  controlled: false, coldChain: false, supplierId,
});

/** A draft kept in localStorage may come from before the manufacturer field existed; fill the missing parts. */
export const normNewItemDraft = (d: Partial<NewItemDraft> | null | undefined, supplierId = ''): NewItemDraft => ({
  ...emptyNewItemDraft(supplierId),
  ...Object.fromEntries(Object.entries(d ?? {}).filter(([, v]) => v !== undefined && v !== null)),
});

export const intOf = (s: string) => Number(normDigits(s).replace(/[^0-9]/g, '') || 0);

const field = 'h-[52px] rounded-2xl border border-input shadow-sm focus-visible:ring-2 focus-visible:ring-primary/30';
const lbl = (t: string, id: string) => <label htmlFor={id} className="mt-2 block text-sm font-semibold text-muted-foreground">{t}</label>;

export function NewItemDialog(props: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initial: NewItemDraft;
  defaultSupplierId?: string;
  idPrefix?: string;
  onSave: (draft: NewItemDraft) => void;
}) {
  const { open, onOpenChange, initial, defaultSupplierId = '', idPrefix = 'ni', onSave } = props;
  const { q } = useSession();
  const qc = useQueryClient();
  const makers = useQuery({ queryKey: ['manufacturers'], queryFn: () => listManufacturers({ data: { token: q.token } }) });
  const sups = useQuery({ queryKey: ['suppliers'], queryFn: () => listSuppliers({ data: { token: q.token } }) });
  const [d, setD] = useState<NewItemDraft>(initial);
  const [errs, setErrs] = useState<Record<string, string>>({});
  const [showMaker, setShowMaker] = useState(false);
  const [makerName, setMakerName] = useState('');

  useEffect(() => {
    if (!open) return;
    setD({ ...emptyNewItemDraft(defaultSupplierId), ...normNewItemDraft(initial), supplierId: initial.supplierId || defaultSupplierId });
    setErrs({});
    setShowMaker(false);
    setMakerName('');
  }, [open, initial, defaultSupplierId]);

  const addMaker = useMutation({
    mutationFn: (name: string) => quickAddManufacturer({ data: { token: q.token, name } }),
    onSuccess: r => {
      toast.success(r.existing ? 'این شرکت از قبل بود و انتخاب شد.' : 'شرکت سازنده اضافه شد.');
      setD(p => ({ ...p, manufacturerId: r.id }));
      setShowMaker(false);
      setMakerName('');
      return qc.invalidateQueries({ queryKey: ['manufacturers'] });
    },
    onError: e => toast.error(e.message),
  });

  const set = (p: Partial<NewItemDraft>) => setD(prev => ({ ...prev, ...p }));
  const save = () => {
    const e: Record<string, string> = {};
    if (d.name.trim().length < 2) e.name = 'نام دارو را وارد کنید';
    if (!d.manufacturerId) e.maker = 'شرکت سازنده را انتخاب یا اضافه کنید';
    setErrs(e);
    if (Object.keys(e).length) return;
    onSave({ ...d, name: d.name.trim().replace(/\s+/g, ' '), form: d.form.trim(), strength: d.strength.trim(), category: d.category.trim(), unit: d.unit.trim(), storage: d.storage.trim() });
  };

  const id = (k: string) => `${idPrefix}-${k}`;
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent dir="rtl" className="max-h-[90dvh] w-[94%] max-w-md overflow-y-auto rounded-3xl">
        <DialogHeader className="text-right sm:text-right">
          <DialogTitle>قلم کالای جدید</DialogTitle>
        </DialogHeader>
        <p className="text-xs leading-5 text-muted-foreground">شرکت سازنده (برند) ویژگی خود دارو است و برای هر قلم جدید الزامی است؛ تأمین‌کننده فروشنده‌ای است که این بسته‌ها را از او می‌خرید.</p>
        {lbl('نام دارو', id('name'))}
        <Input id={id('name')} className={field} placeholder="نام دارو" value={d.name} onChange={e => set({ name: e.target.value })} />
        {errs.name && <p className="text-sm text-destructive">{errs.name}</p>}

        {lbl('شرکت سازنده (برند)', id('maker'))}
        <div className="flex gap-2">
          <select id={id('maker')} className={`${field} min-w-0 flex-1 border-input bg-card px-3`} value={d.manufacturerId} onChange={e => set({ manufacturerId: e.target.value })}>
            <option value="">انتخاب کنید…</option>
            {makers.data?.filter(m => m.active || m.id === d.manufacturerId).map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
          </select>
          <Button type="button" variant="outline" className="h-[52px] shrink-0 rounded-2xl px-3" onClick={() => setShowMaker(v => !v)}>
            <Plus className="h-4 w-4" /> شرکت
          </Button>
        </div>
        {showMaker && (
          <div className="mt-2 flex gap-2 rounded-2xl bg-secondary/60 p-2">
            <Input aria-label="نام شرکت سازنده جدید" className={`${field} min-w-0 flex-1 bg-card`} placeholder="نام شرکت جدید" value={makerName} onChange={e => setMakerName(e.target.value)} />
            <Button type="button" className="h-[52px] shrink-0 rounded-2xl" disabled={makerName.trim().length < 2 || addMaker.isPending} onClick={() => addMaker.mutate(makerName.trim())}>
              {addMaker.isPending ? '…' : 'افزودن'}
            </Button>
          </div>
        )}
        {errs.maker && <p className="text-sm text-destructive">{errs.maker}</p>}

        <div className="grid grid-cols-2 gap-x-2">
          <div>{lbl('شکل دارویی', id('form'))}<Input id={id('form')} className={field} placeholder="مثلاً ویال، قرص" value={d.form} onChange={e => set({ form: e.target.value })} /></div>
          <div>{lbl('قدرت / دوز', id('strength'))}<Input id={id('strength')} className={field} placeholder="مثلاً ۵۰ میلی‌گرم" value={d.strength} onChange={e => set({ strength: e.target.value })} /></div>
          <div>{lbl('دسته', id('category'))}<Input id={id('category')} className={field} placeholder="مثلاً واکسن" value={d.category} onChange={e => set({ category: e.target.value })} /></div>
          <div>{lbl('واحد', id('unit'))}<Input id={id('unit')} className={field} placeholder="ویال ۵۰ میلی" value={d.unit} onChange={e => set({ unit: e.target.value })} /></div>
          <div>{lbl('حداقل موجودی', id('minStock'))}<Input id={id('minStock')} className={field} inputMode="numeric" value={d.minStock} onChange={e => set({ minStock: e.target.value })} /></div>
          <div>{lbl('منع مصرف (روز)', id('withdrawalDays'))}<Input id={id('withdrawalDays')} className={field} inputMode="numeric" value={d.withdrawalDays} onChange={e => set({ withdrawalDays: e.target.value })} /></div>
        </div>
        {lbl('شرایط نگهداری', id('storage'))}
        <Input id={id('storage')} className={field} placeholder="مثلاً یخچال ۲ تا ۸" value={d.storage} onChange={e => set({ storage: e.target.value })} />
        {lbl('تأمین‌کنندهٔ پیش‌فرض (پیشنهاد)', id('supplier'))}
        <select id={id('supplier')} className={`${field} w-full border-input bg-card px-3`} value={d.supplierId} onChange={e => set({ supplierId: e.target.value })}>
          <option value="">بدون پیش‌فرض</option>
          {sups.data?.filter(s => s.active || s.id === d.supplierId).map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
        <label className="mt-2 flex min-h-12 items-center justify-between rounded-2xl border px-3 text-sm">تحت کنترل <Switch checked={d.controlled} onCheckedChange={v => set({ controlled: v })} /></label>
        <label className="mt-2 flex min-h-12 items-center justify-between rounded-2xl border px-3 text-sm">نیازمند زنجیرهٔ سرد <Switch checked={d.coldChain} onCheckedChange={v => set({ coldChain: v })} /></label>
        <Button type="button" className="mt-3 h-[52px] w-full rounded-2xl text-base" onClick={save}>تأیید قلم جدید</Button>
      </DialogContent>
    </Dialog>
  );
}

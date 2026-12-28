import { Factory, Trash2 } from 'lucide-react';
import { Input } from '@project/components/ui/input';
import { cn } from '@project/components/lib/utils';
import { fa } from '../../lib/jalali';
import type { NewItemDraft } from './NewItemDialog';

export type Line = { key: string; itemId: string; newItem: NewItemDraft | null; invoiceName: string; batchNumber: string; expiry: string; count: string; unitPrice: string };
export const emptyLine = (): Line => ({ key: Math.random().toString(36).slice(2), itemId: '', newItem: null, invoiceName: '', batchNumber: '', expiry: '', count: '1', unitPrice: '' });

const f = 'h-[52px] rounded-2xl border border-input shadow-sm focus-visible:ring-2 focus-visible:ring-primary/30';
const lab = 'mb-1 block text-xs font-semibold text-muted-foreground';

export function LineRow(props: {
  line: Line;
  index: number;
  items: { id: string; name: string; manufacturerId: string }[];
  makers: { id: string; name: string }[];
  error?: string;
  onChange: (l: Line) => void;
  onRemove: () => void;
  onOpenNewItem: () => void;
}) {
  const { line, index, items, makers, error, onChange, onRemove, onOpenNewItem } = props;
  const set = (p: Partial<Line>) => onChange({ ...line, ...p });
  const makerName = (id: string) => makers.find(m => m.id === id)?.name ?? '';
  const autoMaker = line.itemId && line.itemId !== 'new' ? makerName(items.find(i => i.id === line.itemId)?.manufacturerId ?? '') : '';
  const newMaker = line.newItem?.manufacturerId ? makerName(line.newItem.manufacturerId) : '';
  return (
    <div className={cn('rounded-2xl border border-border/70 bg-card p-3 shadow-sm', error && 'border-destructive')}>
      <div className="mb-2 flex items-center gap-2">
        <span className="flex h-7 min-w-7 items-center justify-center rounded-full bg-primary px-2 text-xs font-bold text-primary-foreground">قلم {fa(index + 1)}</span>
        <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">{line.invoiceName && `روی فاکتور: ${line.invoiceName}`}</span>
        <button type="button" aria-label="حذف قلم" onClick={onRemove} className="grid h-11 w-11 place-items-center rounded-xl text-destructive transition hover:bg-destructive/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring active:scale-95"><Trash2 className="h-4 w-4" /></button>
      </div>
      <div className="grid grid-cols-2 gap-x-2 gap-y-2 sm:grid-cols-6">
        <div className="col-span-2 sm:col-span-3">
          <label className={lab}>دارو</label>
          <select aria-label="دارو" className={cn(f, 'w-full border-input bg-card px-2', !line.itemId && 'text-muted-foreground')} value={line.itemId} onChange={e => set({ itemId: e.target.value })}>
            <option value="">انتخاب دارو…</option>
            {items.map(i => <option key={i.id} value={i.id}>{i.name}</option>)}
            <option value="new">+ داروی جدید</option>
          </select>
        </div>
        <div className="col-span-2 sm:col-span-3">
          <label className={lab}>شرکت سازنده</label>
          {line.itemId === 'new' ? (
            <button
              type="button"
              onClick={onOpenNewItem}
              className={cn(f, 'flex w-full items-center justify-between gap-2 border-primary/50 bg-secondary/60 px-3 text-right text-sm')}
            >
              <span className="min-w-0 flex-1 truncate">
                {line.newItem?.name ? `${line.newItem.name}${newMaker ? ` · ${newMaker}` : ''}` : 'قلم جدید: نام و شرکت سازنده…'}
              </span>
              <span className="shrink-0 text-xs font-semibold text-primary">{line.newItem?.name ? 'ویرایش' : 'تعریف'}</span>
            </button>
          ) : (
            <div className={cn(f, 'flex w-full items-center gap-1.5 border-transparent bg-muted/40 px-3 text-xs text-muted-foreground')}>
              <Factory className="h-4 w-4 shrink-0" aria-hidden />
              <span className="truncate">{line.itemId ? autoMaker || 'تعیین نشده' : 'با انتخاب دارو پر می‌شود'}</span>
            </div>
          )}
        </div>
        <div className="col-span-2 sm:col-span-2">
          <label className={lab}>شماره بچ</label>
          <Input aria-label="شماره بچ" dir="ltr" className={cn(f, 'w-full text-left font-mono uppercase')} placeholder="مثلاً OX-2291" value={line.batchNumber} onChange={e => set({ batchNumber: e.target.value })} />
        </div>
        <div className="col-span-2 sm:col-span-2">
          <label className={lab}>تاریخ انقضا (شمسی)</label>
          <Input aria-label="انقضا" dir="ltr" className={cn(f, 'w-full text-left')} placeholder="۱۴۰۵/۰۶/۳۱" value={line.expiry} onChange={e => set({ expiry: e.target.value })} />
        </div>
        <div className="col-span-1 sm:col-span-1">
          <label className={lab}>تعداد بسته</label>
          <Input aria-label="تعداد بسته" inputMode="numeric" className={cn(f, 'w-full text-center')} placeholder="تعداد" value={line.count} onChange={e => set({ count: e.target.value })} />
        </div>
        <div className="col-span-1 sm:col-span-1">
          <label className={lab}>فی واحد (تومان)</label>
          <Input aria-label="فی واحد (تومان)" inputMode="numeric" className={cn(f, 'w-full')} placeholder="۰" value={line.unitPrice} onChange={e => set({ unitPrice: e.target.value })} />
        </div>
      </div>
      {error && <p className="mt-2 text-sm font-semibold text-destructive">{error}</p>}
    </div>
  );
}

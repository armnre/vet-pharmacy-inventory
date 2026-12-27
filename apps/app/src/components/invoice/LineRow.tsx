import { Factory, Trash2 } from 'lucide-react';
import { Input } from '@project/components/ui/input';
import { cn } from '@project/components/lib/utils';
import { fa } from '../../lib/jalali';
import type { NewItemDraft } from './NewItemDialog';

export type Line = { key: string; itemId: string; newItem: NewItemDraft | null; invoiceName: string; batchNumber: string; expiry: string; count: string; unitPrice: string };
export const emptyLine = (): Line => ({ key: Math.random().toString(36).slice(2), itemId: '', newItem: null, invoiceName: '', batchNumber: '', expiry: '', count: '1', unitPrice: '' });

const f = 'h-11 rounded-xl border border-input shadow-sm focus-visible:ring-2 focus-visible:ring-primary/30';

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
    <div className={cn('rounded-2xl border bg-card p-3', error && 'border-destructive')}>
      <div className="mb-2 flex items-center gap-2">
        <span className="flex h-6 w-6 items-center justify-center rounded-full bg-secondary text-xs font-bold">{fa(index + 1)}</span>
        <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">{line.invoiceName && `روی فاکتور: ${line.invoiceName}`}</span>
        <button type="button" aria-label="حذف قلم" onClick={onRemove} className="rounded-lg p-1.5 text-destructive"><Trash2 className="h-4 w-4" /></button>
      </div>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-6">
        <select aria-label="دارو" className={cn(f, 'col-span-2 border-input bg-card px-2 sm:col-span-3', !line.itemId && 'text-muted-foreground')} value={line.itemId} onChange={e => set({ itemId: e.target.value })}>
          <option value="">انتخاب دارو…</option>
          {items.map(i => <option key={i.id} value={i.id}>{i.name}</option>)}
          <option value="new">+ داروی جدید</option>
        </select>
        {line.itemId === 'new' ? (
          <button
            type="button"
            onClick={onOpenNewItem}
            className={cn(f, 'col-span-2 flex items-center justify-between gap-2 border-primary/50 bg-secondary/60 px-3 text-right text-sm sm:col-span-3')}
          >
            <span className="min-w-0 flex-1 truncate">
              {line.newItem?.name ? `${line.newItem.name}${newMaker ? ` · ${newMaker}` : ''}` : 'قلم جدید: نام و شرکت سازنده…'}
            </span>
            <span className="shrink-0 text-xs font-semibold text-primary">{line.newItem?.name ? 'ویرایش' : 'تعریف'}</span>
          </button>
        ) : (
          <div className={cn(f, 'col-span-2 flex items-center gap-1.5 border-transparent bg-transparent px-1 text-xs text-muted-foreground sm:col-span-3')}>
            <Factory className="h-4 w-4 shrink-0" aria-hidden />
            <span className="truncate">شرکت سازنده: {line.itemId ? autoMaker || 'تعیین نشده' : '—'}</span>
          </div>
        )}
        <Input aria-label="شماره بچ" dir="ltr" className={cn(f, 'col-span-2 text-left font-mono uppercase sm:col-span-2')} placeholder="بچ" value={line.batchNumber} onChange={e => set({ batchNumber: e.target.value })} />
        <Input aria-label="انقضا" dir="ltr" className={cn(f, 'text-left')} placeholder="انقضا ۱۴۰۵/۰۶/۳۱" value={line.expiry} onChange={e => set({ expiry: e.target.value })} />
        <Input aria-label="تعداد بسته" inputMode="numeric" className={f} placeholder="تعداد" value={line.count} onChange={e => set({ count: e.target.value })} />
        <Input aria-label="فی واحد (تومان)" inputMode="numeric" className={cn(f, 'col-span-2 sm:col-span-2')} placeholder="فی واحد (تومان)" value={line.unitPrice} onChange={e => set({ unitPrice: e.target.value })} />
      </div>
      {error && <p className="mt-1 text-sm text-destructive">{error}</p>}
    </div>
  );
}

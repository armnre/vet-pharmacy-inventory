import { useNavigate } from '@tanstack/react-router';
import { useEffect, useState } from 'react';
import { Search } from 'lucide-react';
import { cn } from '@project/components/lib/utils';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@project/components/ui/dialog';
import { searchPages, type NavUser } from '../lib/nav';

/** Ctrl+K page finder: only pages this user may open. */
export function CommandPalette({ open, onOpenChange, user }: { open: boolean; onOpenChange: (v: boolean) => void; user: NavUser }) {
  const [q, setQ] = useState('');
  const [sel, setSel] = useState(0);
  const nav = useNavigate();
  const results = searchPages(user, q).slice(0, 8);
  useEffect(() => {
    if (open) {
      setQ('');
      setSel(0);
    }
  }, [open]);
  const go = (i: number) => {
    const p = results[i];
    if (!p) return;
    onOpenChange(false);
    nav({ to: p.to as never, search: p.search as never });
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent dir="rtl" className="top-[15%] w-[94%] max-w-lg translate-y-0 gap-0 overflow-hidden rounded-2xl p-0">
        <DialogTitle className="sr-only">جستجوی صفحه‌ها</DialogTitle>
        <DialogDescription className="sr-only">نام صفحه را بنویسید و Enter بزنید.</DialogDescription>
        <div className="flex items-center gap-2 border-b px-4">
          <Search aria-hidden className="h-5 w-5 text-muted-foreground" />
          <input
            autoFocus
            value={q}
            onChange={e => {
              setQ(e.target.value);
              setSel(0);
            }}
            onKeyDown={e => {
              if (e.key === 'ArrowDown') { e.preventDefault(); setSel(s => Math.min(s + 1, results.length - 1)); }
              if (e.key === 'ArrowUp') { e.preventDefault(); setSel(s => Math.max(s - 1, 0)); }
              if (e.key === 'Enter') go(sel);
            }}
            aria-label="جستجوی صفحه‌ها"
            placeholder="مثلاً موجودی یا گزارش"
            className="h-14 flex-1 bg-transparent outline-none focus-visible:outline-none"
          />
        </div>
        <ul role="listbox" aria-label="نتیجه‌ها" className="max-h-80 overflow-y-auto p-2">
          {results.length === 0 && <li className="p-6 text-center text-sm text-muted-foreground">صفحه‌ای پیدا نشد.</li>}
          {results.map((p, i) => (
            <li key={p.key} role="option" aria-selected={i === sel}>
              <button type="button" onMouseEnter={() => setSel(i)} onClick={() => go(i)} className={cn('flex min-h-12 w-full items-center gap-3 rounded-xl px-3 py-2 text-right', i === sel && 'bg-secondary')}>
                <p.icon aria-hidden className="h-5 w-5 shrink-0 text-primary" />
                <span className="min-w-0">
                  <b className="block text-sm">{p.title}</b>
                  <span className="block truncate text-xs text-muted-foreground">{p.desc}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      </DialogContent>
    </Dialog>
  );
}

import type { LucideIcon } from 'lucide-react';
import { cn } from '@project/components/lib/utils';

type Option<T> = { value: T; label: string; icon?: LucideIcon };

export function Segmented<T extends string>({ value, onChange, options }: { value: T; onChange: (v: T) => void; options: Option<T>[] }) {
  return (
    <div role="tablist" className="mb-4 flex gap-1 overflow-x-auto rounded-2xl border border-border/60 bg-muted/60 p-1 [scrollbar-width:none]">
      {options.map(o => {
        const on = value === o.value;
        return (
          <button
            key={o.value}
            role="tab"
            aria-selected={on}
            onClick={() => onChange(o.value)}
            className={cn(
              'flex min-h-11 min-w-fit flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl px-3 text-[13px] font-semibold transition-all',
              on ? 'bg-card text-primary shadow-sm ring-1 ring-border/60' : 'text-muted-foreground hover:text-foreground',
            )}
          >
            {o.icon && <o.icon className="h-4 w-4 shrink-0" />}
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

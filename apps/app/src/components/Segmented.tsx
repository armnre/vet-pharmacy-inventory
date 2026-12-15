import { cn } from '@project/components/lib/utils';

export function Segmented<T extends string>({ value, onChange, options }: { value: T; onChange: (v: T) => void; options: { value: T; label: string }[] }) {
  return (
    <div role="tablist" className="mb-3 flex gap-1 rounded-2xl bg-muted p-1">
      {options.map(o => (
        <button key={o.value} role="tab" aria-selected={value === o.value} onClick={() => onChange(o.value)} className={cn('min-h-11 flex-1 rounded-xl text-sm font-semibold transition', value === o.value ? 'bg-card text-primary shadow-sm' : 'text-muted-foreground')}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

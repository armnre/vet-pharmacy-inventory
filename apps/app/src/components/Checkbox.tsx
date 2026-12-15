import { Check } from 'lucide-react';
import { cn } from '@project/components/lib/utils';

/** Visual checkbox; the surrounding card handles the click. */
export function Checkbox({ checked, disabled }: { checked: boolean; disabled?: boolean }) {
  return (
    <span role="checkbox" aria-checked={checked} aria-disabled={disabled} className={cn('grid h-6 w-6 shrink-0 place-items-center rounded-lg border-2', checked ? 'border-primary bg-primary text-primary-foreground' : 'border-border', disabled && 'opacity-40')}>
      {checked && <Check className="h-4 w-4" />}
    </span>
  );
}

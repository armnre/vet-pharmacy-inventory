import { Link } from '@tanstack/react-router';
import { ChevronRight } from 'lucide-react';

/** Kept for existing pages; same component as the design system's PageHeader. */
export { PageHeader } from './ds';

export function BackHeader({ title, subtitle, action }: { title: string; subtitle?: string; action?: React.ReactNode }) {
  return (
    <div className="no-print mb-5 flex items-center gap-3">
      <Link to="/more" aria-label="بازگشت" className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl border bg-card shadow-sm transition active:scale-95">
        <ChevronRight className="h-5 w-5" />
      </Link>
      <div className="min-w-0 flex-1">
        <h1 className="text-title truncate">{title}</h1>
        {subtitle && <p className="truncate text-[13px] text-muted-foreground">{subtitle}</p>}
      </div>
      {action}
    </div>
  );
}

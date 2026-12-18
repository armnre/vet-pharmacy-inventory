import { Link, useRouterState } from '@tanstack/react-router';
import { ChevronRight } from 'lucide-react';
import { PAGES } from '../lib/nav';

/** Kept for existing pages; same component as the design system's PageHeader. */
export { PageHeader } from './ds';

/**
 * Header for every inner page: back to «بیشتر», the page's own icon (from the menu), title,
 * one-line description and the main action. Same look as PageHeader so all pages match.
 */
export function BackHeader({ title, subtitle, action }: { title: string; subtitle?: string; action?: React.ReactNode }) {
  const path = useRouterState({ select: s => s.location.pathname });
  const page = PAGES.find(p => p.to === path);
  const Icon = page?.icon;
  return (
    <div className="no-print mb-6 flex flex-wrap items-center gap-3">
      <Link
        to="/more"
        aria-label="بازگشت به «بیشتر»"
        className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl border border-border/80 bg-card text-muted-foreground shadow-sm transition hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring active:scale-95"
      >
        <ChevronRight aria-hidden className="h-5 w-5" />
      </Link>
      {Icon && (
        <span aria-hidden className="hidden h-11 w-11 shrink-0 place-items-center rounded-xl bg-secondary text-primary sm:grid">
          <Icon className="h-5 w-5" />
        </span>
      )}
      <div className="min-w-0 flex-1">
        <h1 className="text-title leading-tight">{title}</h1>
        {(subtitle ?? page?.desc) && <p className="text-caption mt-0.5 text-muted-foreground">{subtitle ?? page?.desc}</p>}
      </div>
      {action && <div className="flex w-full shrink-0 flex-wrap gap-2 sm:w-auto [&>*]:flex-1 sm:[&>*]:flex-none">{action}</div>}
    </div>
  );
}

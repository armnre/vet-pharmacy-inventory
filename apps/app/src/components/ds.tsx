/**
 * Design-system primitives (round 2). One look for every page: tokens come from index.css,
 * so these work unchanged in light and dark mode.
 */
import { type ReactNode, useId } from 'react';
import { AlertTriangle, Check, CheckCircle2, CircleDashed, Inbox, Info, Loader2, RotateCw, XCircle, type LucideIcon } from 'lucide-react';
import { Link } from '@tanstack/react-router';
import { cn } from '@project/components/lib/utils';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@project/components/ui/alert-dialog';
import { fa } from '../lib/jalali';

export function PageHeader({ icon: Icon, title, description, subtitle, action }: { icon?: LucideIcon; title: string; description?: string; subtitle?: string; action?: ReactNode }) {
  const text = description ?? subtitle;
  return (
    <div className="no-print mb-5 flex flex-wrap items-center gap-3">
      {Icon && (
        <span aria-hidden className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-gradient-to-br from-primary/15 to-primary/5 text-primary ring-1 ring-primary/10">
          <Icon className="h-6 w-6" />
        </span>
      )}
      <div className="min-w-0 flex-1">
        <h1 className="text-title">{title}</h1>
        {text && <p className="text-caption mt-0.5 text-muted-foreground">{text}</p>}
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
}

export function Card({ children, className, as: As = 'div' }: { children: ReactNode; className?: string; as?: 'div' | 'section' }) {
  return <As className={cn('rounded-2xl border border-border/80 bg-card p-4 text-card-foreground shadow-sm', className)}>{children}</As>;
}

export type Tone = 'neutral' | 'primary' | 'success' | 'warning' | 'danger';
const TONE: Record<Tone, string> = {
  neutral: 'bg-muted text-muted-foreground',
  primary: 'bg-secondary text-secondary-foreground',
  success: 'bg-success-soft text-success',
  warning: 'bg-warning-soft text-warning',
  danger: 'bg-danger-soft text-destructive',
};
const TONE_ICON: Record<Tone, LucideIcon> = { neutral: CircleDashed, primary: Info, success: CheckCircle2, warning: AlertTriangle, danger: XCircle };

/** Status = colour + icon + text, never colour alone. */
export function StatusBadge({ tone, children, icon }: { tone: Tone; children: ReactNode; icon?: LucideIcon }) {
  const Icon = icon ?? TONE_ICON[tone];
  return (
    <span className={cn('inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-semibold', TONE[tone])}>
      <Icon aria-hidden className="h-3.5 w-3.5" />
      {children}
    </span>
  );
}

/** A "today's work" tile: a count, what it means and where to act. Zero is shown calmly. */
export function StatCard({ icon: Icon, value, label, hint, tone = 'primary', to, search }: { icon: LucideIcon; value: number; label: string; hint?: string; tone?: Tone; to?: string; search?: Record<string, string> }) {
  const calm = value === 0;
  const body = (
    <div className={cn('flex h-full min-h-[108px] flex-col justify-between gap-3 rounded-2xl border border-border/80 bg-card p-3.5 shadow-sm transition duration-200 sm:p-4', to && 'hover:-translate-y-0.5 hover:border-primary/30 hover:shadow-md active:scale-[.98]', calm && 'bg-card/70 shadow-none', !calm && tone === 'danger' && 'border-destructive/30')}>
      <div className="flex items-start justify-between gap-2">
        <span aria-hidden className={cn('grid h-9 w-9 shrink-0 place-items-center rounded-xl', calm ? TONE.neutral : TONE[tone])}>
          <Icon className="h-[18px] w-[18px]" />
        </span>
        {calm ? <span className="rounded-full bg-muted px-2 py-0.5 text-caption font-semibold text-muted-foreground">بدون مورد</span> : <span className={cn('text-[28px] font-extrabold leading-none tabular-nums', tone === 'danger' ? 'text-destructive' : tone === 'warning' ? 'text-warning' : 'text-foreground')}>{fa(value)}</span>}
      </div>
      <div className="min-w-0">
        <div className="text-sm font-bold leading-6">{label}</div>
        {hint && <div className="hidden text-caption text-muted-foreground sm:block">{hint}</div>}
      </div>
    </div>
  );
  return to ? <Link to={to as never} search={search as never} className="block rounded-2xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">{body}</Link> : body;
}

export function EmptyState({ icon: Icon = Inbox, title, children, action }: { icon?: LucideIcon; title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-3 rounded-2xl border border-dashed bg-card/50 px-6 py-10 text-center">
      <span aria-hidden className="grid h-12 w-12 place-items-center rounded-2xl bg-muted text-muted-foreground">
        <Icon className="h-6 w-6" />
      </span>
      <p className="font-semibold">{title}</p>
      {children && <div className="text-caption max-w-sm text-muted-foreground">{children}</div>}
      {action}
    </div>
  );
}

export function LoadingSkeleton({ rows = 3, className }: { rows?: number; className?: string }) {
  return (
    <div role="status" aria-label="در حال بارگذاری" className={cn('space-y-3', className)}>
      {Array.from({ length: rows }, (_, i) => <div key={i} className="h-20 animate-pulse rounded-2xl bg-muted/70" />)}
    </div>
  );
}

export function ErrorState({ message = 'اطلاعات بارگذاری نشد.', onRetry }: { message?: string; onRetry?: () => void }) {
  return (
    <div role="alert" className="flex flex-col items-center gap-3 rounded-2xl border border-destructive/20 bg-danger-soft px-6 py-6 text-center">
      <XCircle aria-hidden className="h-6 w-6 text-destructive" />
      <p className="text-sm font-semibold text-destructive">{message}</p>
      {onRetry && (
        <button type="button" onClick={onRetry} className="btn btn-outline">
          <RotateCw aria-hidden className="h-4 w-4" /> تلاش دوباره
        </button>
      )}
    </div>
  );
}

export function ConfirmDialog({ open, onOpenChange, title, description, confirmLabel = 'تأیید', danger, busy, onConfirm }: { open: boolean; onOpenChange: (v: boolean) => void; title: string; description?: ReactNode; confirmLabel?: string; danger?: boolean; busy?: boolean; onConfirm: () => void }) {
  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent dir="rtl" className="w-[92%] max-w-sm rounded-2xl">
        <AlertDialogHeader className="text-right sm:text-right">
          <AlertDialogTitle className="leading-7">{title}</AlertDialogTitle>
          {description && <AlertDialogDescription className="text-right leading-7">{description}</AlertDialogDescription>}
        </AlertDialogHeader>
        <AlertDialogFooter className="flex-row gap-2 sm:justify-start">
          <AlertDialogAction disabled={busy} onClick={onConfirm} className={cn('btn flex-1', danger ? 'btn-danger' : 'btn-primary')}>
            {busy && <Loader2 aria-hidden className="h-4 w-4 animate-spin" />} {confirmLabel}
          </AlertDialogAction>
          <AlertDialogCancel className="btn btn-outline mt-0 flex-1">انصراف</AlertDialogCancel>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

/** Mobile: a slim progress bar with "step x of n · name" (no truncated labels). Desktop: every step named. */
export function Stepper({ steps, current }: { steps: string[]; current: number }) {
  const pct = ((current + 1) / steps.length) * 100;
  return (
    <div>
      <div className="md:hidden" aria-hidden>
        <div className="mb-1.5 flex items-baseline justify-between text-sm">
          <b>{steps[current]}</b>
          <span className="text-caption text-muted-foreground">مرحله‌ی {fa(current + 1)} از {fa(steps.length)}</span>
        </div>
        <div className="h-1.5 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-primary transition-all duration-300" style={{ width: `${pct}%` }} /></div>
      </div>
      <ol className="sr-only flex items-center gap-2 md:not-sr-only md:flex" aria-label="مراحل">
        {steps.map((s, i) => {
          const done = i < current;
          const on = i === current;
          return (
            <li key={s} aria-current={on ? 'step' : undefined} className="flex min-w-0 flex-1 items-center gap-2">
              <span className={cn('grid h-8 w-8 shrink-0 place-items-center rounded-full text-sm font-bold', done ? 'bg-primary text-primary-foreground' : on ? 'border-2 border-primary text-primary' : 'bg-muted text-muted-foreground')}>
                {done ? <Check aria-hidden className="h-4 w-4" /> : fa(i + 1)}
              </span>
              <span className={cn('whitespace-nowrap text-sm', on ? 'font-bold' : 'text-muted-foreground')}>{s}</span>
              {i < steps.length - 1 && <span aria-hidden className="h-px min-w-3 flex-1 bg-border" />}
            </li>
          );
        })}
      </ol>
    </div>
  );
}

/** Label + control + help/error text, wired with ids for screen readers. */
export function FormField({ label, error, hint, required, children }: { label: string; error?: string; hint?: string; required?: boolean; children: (props: { id: string; 'aria-invalid'?: boolean; 'aria-describedby'?: string }) => ReactNode }) {
  const id = useId();
  const desc = error ? `${id}-err` : hint ? `${id}-hint` : undefined;
  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="block text-sm font-semibold">
        {label} {required && <span className="text-destructive">*</span>}
      </label>
      {children({ id, 'aria-invalid': error ? true : undefined, 'aria-describedby': desc })}
      {error ? (
        <p id={desc} className="text-caption font-medium text-destructive">{error}</p>
      ) : hint ? (
        <p id={desc} className="text-caption text-muted-foreground">{hint}</p>
      ) : null}
    </div>
  );
}

export function SectionTitle({ title, action }: { title: string; action?: ReactNode }) {
  return (
    <div className="mb-3 mt-8 flex items-center justify-between gap-2">
      <h2 className="flex items-center gap-2 text-[15px] font-bold text-foreground/90"><span aria-hidden className="h-4 w-1 rounded-full bg-primary/70" />{title}</h2>
      {action}
    </div>
  );
}

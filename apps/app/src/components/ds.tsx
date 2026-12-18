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
        <span aria-hidden className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-secondary text-primary">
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
  return <As className={cn('rounded-xl border bg-card p-4 text-card-foreground shadow-sm', className)}>{children}</As>;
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
    <div className={cn('flex h-full min-h-[96px] items-start gap-3 rounded-xl border bg-card p-4 shadow-sm transition', to && 'hover:border-primary/40 active:scale-[.99]')}>
      <span aria-hidden className={cn('grid h-11 w-11 shrink-0 place-items-center rounded-xl', calm ? TONE.neutral : TONE[tone])}>
        <Icon className="h-5 w-5" />
      </span>
      <div className="min-w-0 flex-1">
        <div className="text-2xl font-extrabold leading-tight">{fa(value)}</div>
        <div className="text-sm font-semibold">{label}</div>
        {hint && <div className="text-caption text-muted-foreground">{hint}</div>}
      </div>
    </div>
  );
  return to ? <Link to={to as never} search={search as never} className="block rounded-xl">{body}</Link> : body;
}

export function EmptyState({ icon: Icon = Inbox, title, children, action }: { icon?: LucideIcon; title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed bg-card/60 px-6 py-8 text-center">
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
      {Array.from({ length: rows }, (_, i) => <div key={i} className="h-20 animate-pulse rounded-xl bg-muted" />)}
    </div>
  );
}

export function ErrorState({ message = 'اطلاعات بارگذاری نشد.', onRetry }: { message?: string; onRetry?: () => void }) {
  return (
    <div role="alert" className="flex flex-col items-center gap-3 rounded-xl border border-destructive/30 bg-danger-soft px-6 py-6 text-center">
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

export function Stepper({ steps, current }: { steps: string[]; current: number }) {
  return (
    <ol className="flex items-center gap-2" aria-label="مراحل">
      {steps.map((s, i) => {
        const done = i < current;
        const on = i === current;
        return (
          <li key={s} aria-current={on ? 'step' : undefined} className="flex min-w-0 flex-1 items-center gap-2">
            <span className={cn('grid h-8 w-8 shrink-0 place-items-center rounded-full text-sm font-bold', done ? 'bg-primary text-primary-foreground' : on ? 'border-2 border-primary text-primary' : 'bg-muted text-muted-foreground')}>
              {done ? <Check aria-hidden className="h-4 w-4" /> : fa(i + 1)}
            </span>
            <span className={cn('truncate text-sm', on ? 'font-bold' : 'text-muted-foreground')}>{s}</span>
            {i < steps.length - 1 && <span aria-hidden className="h-px flex-1 bg-border" />}
          </li>
        );
      })}
    </ol>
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
    <div className="mb-3 mt-7 flex items-center justify-between gap-2">
      <h2 className="text-heading">{title}</h2>
      {action}
    </div>
  );
}

import { useEffect, useState } from 'react';
import { Inbox } from 'lucide-react';
import { cn } from '@project/components/lib/utils';
import { STATUS_NAMES, STATUS_TONE, type EffStatus } from '../lib/constants';
import { fa } from '../lib/jalali';

const TONES = {
  ok: 'bg-success-soft text-success',
  warn: 'bg-warning-soft text-warning',
  bad: 'bg-danger-soft text-destructive',
  muted: 'bg-muted text-muted-foreground',
  info: 'bg-secondary text-secondary-foreground',
};

export function Tag({ tone, children, className }: { tone: keyof typeof TONES; children: React.ReactNode; className?: string }) {
  return <span className={cn('inline-flex items-center whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold', TONES[tone], className)}>{children}</span>;
}

export function StatusTag({ status }: { status: EffStatus }) {
  return <Tag tone={STATUS_TONE[status]}>{STATUS_NAMES[status]}</Tag>;
}

export function Serial({ children }: { children: React.ReactNode }) {
  return (
    <span dir="ltr" className="font-mono text-[13px] tracking-tight">
      {children}
    </span>
  );
}

export function Kpi({ value, label, tone = 'ok', onClick, icon: Icon }: { value: number; label: string; tone?: 'ok' | 'warn' | 'bad'; onClick?: () => void; icon?: typeof Inbox }) {
  const chip = tone === 'warn' ? 'bg-warning-soft text-warning' : tone === 'bad' ? 'bg-danger-soft text-destructive' : 'bg-secondary text-secondary-foreground';
  return (
    <button type="button" onClick={onClick} className="group relative flex flex-col items-start gap-3 overflow-hidden rounded-2xl border bg-card p-4 text-right shadow-sm transition hover:-translate-y-0.5 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring active:scale-[.98]">
      {Icon && <span aria-hidden className={cn('grid h-9 w-9 place-items-center rounded-xl', chip)}><Icon className="h-[18px] w-[18px]" /></span>}
      <b className={cn('block text-3xl font-extrabold leading-none tabular-nums', tone === 'ok' ? 'text-foreground' : tone === 'warn' ? 'text-warning' : 'text-destructive')}>{fa(value)}</b>
      <span className="text-[13px] font-medium text-muted-foreground">{label}</span>
    </button>
  );
}

export function Section({ title, children, action }: { title: string; children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <section className="mt-8">
      <div className="mb-3 flex items-center justify-between gap-2">
        <h2 className="text-[15px] font-bold text-foreground/90">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

export function Empty({ children, icon: Icon = Inbox, action }: { children: React.ReactNode; icon?: typeof Inbox; action?: React.ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-3 rounded-2xl border border-dashed bg-card/50 px-6 py-12 text-center text-sm text-muted-foreground">
      <span aria-hidden className="grid h-12 w-12 place-items-center rounded-2xl bg-muted">
        <Icon className="h-6 w-6" />
      </span>
      <div className="max-w-sm font-medium leading-7 text-foreground/80">{children}</div>
      {action}
    </div>
  );
}

export function Card({ children, className, onClick }: { children: React.ReactNode; className?: string; onClick?: () => void }) {
  return (
    <div onClick={onClick} className={cn('rounded-2xl border border-border/80 bg-card p-4 text-card-foreground shadow-sm', onClick && 'cursor-pointer transition hover:border-primary/40 hover:shadow-md active:scale-[.99]', className)}>
      {children}
    </div>
  );
}

export function Row({ children, aside }: { children: React.ReactNode; aside?: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3 border-b py-3 last:border-0">
      <div className="min-w-0 flex-1">{children}</div>
      {aside && <div className="shrink-0 text-sm text-muted-foreground">{aside}</div>}
    </div>
  );
}

/**
 * Renders a QR code as inline SVG (generated in the browser).
 * A4: always 4-module quiet zone, pure black modules on pure white in both themes, crisp edges.
 */
export function Qr({ text, className, level = 'M', style }: { text: string; className?: string; level?: 'L' | 'M' | 'Q' | 'H'; style?: React.CSSProperties }) {
  const [svg, setSvg] = useState('');
  useEffect(() => {
    let alive = true;
    import('qrcode')
      .then(m => m.default.toString(text, { type: 'svg', margin: 4, errorCorrectionLevel: level, color: { dark: '#000000', light: '#ffffff' } }))
      .then(s => {
        if (!alive) return;
        // Fixed black-on-white regardless of theme; crispEdges keeps module borders razor sharp when printed.
        const crisp = s.replace(/\sshape-rendering="[^"]*"/g, '').replace('<svg ', '<svg shape-rendering="crispEdges" ');
        setSvg(crisp);
      });
    return () => {
      alive = false;
    };
  }, [text, level]);
  return <div style={style} className={cn('aspect-square overflow-hidden bg-white [&>svg]:block [&>svg]:h-full [&>svg]:w-full', className)} dangerouslySetInnerHTML={{ __html: svg }} />;
}

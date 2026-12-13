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
  const bg = tone === 'warn' ? 'bg-warning-soft text-warning' : tone === 'bad' ? 'bg-danger-soft text-destructive' : 'bg-secondary text-secondary-foreground';
  return (
    <button type="button" onClick={onClick} className={cn('relative overflow-hidden rounded-[20px] p-4 text-right transition active:scale-[.98]', bg)}>
      {Icon && <Icon aria-hidden className="absolute left-3 top-3 h-5 w-5 opacity-70" />}
      <b className="block text-4xl font-extrabold leading-tight">{fa(value)}</b>
      <span className="text-sm font-medium text-foreground/80">{label}</span>
    </button>
  );
}

export function Section({ title, children, action }: { title: string; children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <section className="mt-6">
      <div className="mb-2 flex items-center justify-between gap-2">
        <h3 className="text-[15px] font-bold">{title}</h3>
        {action}
      </div>
      {children}
    </section>
  );
}

export function Empty({ children, icon: Icon = Inbox, action }: { children: React.ReactNode; icon?: typeof Inbox; action?: React.ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-3 rounded-[20px] border border-dashed bg-card/50 px-6 py-8 text-center text-sm text-muted-foreground">
      <span className="grid h-12 w-12 place-items-center rounded-2xl bg-muted">
        <Icon className="h-6 w-6" />
      </span>
      <div className="leading-7">{children}</div>
      {action}
    </div>
  );
}

export function Card({ children, className, onClick }: { children: React.ReactNode; className?: string; onClick?: () => void }) {
  return (
    <div onClick={onClick} className={cn('rounded-[18px] border bg-card p-4 shadow-sm', onClick && 'cursor-pointer active:scale-[.99] transition', className)}>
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

/** Renders a QR code as inline SVG (generated in the browser). */
export function Qr({ text, className }: { text: string; className?: string }) {
  const [svg, setSvg] = useState('');
  useEffect(() => {
    let alive = true;
    import('qrcode').then(m => m.default.toString(text, { type: 'svg', margin: 0, errorCorrectionLevel: 'M' })).then(s => {
      if (alive) setSvg(s);
    });
    return () => {
      alive = false;
    };
  }, [text]);
  return <div className={cn('aspect-square [&>svg]:h-full [&>svg]:w-full', className)} dangerouslySetInnerHTML={{ __html: svg }} />;
}

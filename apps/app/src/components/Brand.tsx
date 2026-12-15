import { DemoBanner } from './DemoBanner';
import { cn } from '@project/components/lib/utils';

/** Brand mark: a shield with a medical cross and a QR corner — vet pharmacy with tracking. */
export function Logo({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 64 64" className={cn('h-12 w-12', className)} aria-hidden>
      <rect width="64" height="64" rx="18" className="fill-primary" />
      <path d="M32 11 50 17v13c0 11.5-7.6 19.8-18 23-10.4-3.2-18-11.5-18-23V17z" className="fill-primary-foreground/15" />
      <path d="M28 22h8v7h7v8h-7v7h-8v-7h-7v-8h7z" className="fill-primary-foreground" />
      <rect x="44" y="44" width="9" height="9" rx="2" className="fill-none stroke-primary-foreground" strokeWidth="2.2" />
      <rect x="47" y="47" width="3" height="3" className="fill-primary-foreground" />
    </svg>
  );
}

export function BrandHeader({ subtitle }: { subtitle: string }) {
  return (
    <div className="flex flex-col items-center text-center">
      <div className="animate-in zoom-in-50 fade-in duration-500">
        <Logo className="h-20 w-20 drop-shadow-xl" />
      </div>
      <h1 className="mt-5 text-[26px] font-extrabold tracking-tight">انبار دارویی دامپزشکی</h1>
      <p className="mt-1 text-sm text-muted-foreground">{subtitle}</p>
    </div>
  );
}

export function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <main className="relative min-h-dvh overflow-hidden bg-background">
      <DemoBanner />
      <div aria-hidden className="pointer-events-none absolute -right-24 -top-24 h-72 w-72 rounded-full bg-primary/15 blur-3xl" />
      <div aria-hidden className="pointer-events-none absolute -bottom-24 -left-24 h-72 w-72 rounded-full bg-primary/10 blur-3xl" />
      <div className="relative mx-auto flex min-h-dvh max-w-md flex-col justify-center px-5 pb-[max(2rem,env(safe-area-inset-bottom))] pt-[max(2rem,env(safe-area-inset-top))]">
        {children}
        <p className="mt-10 text-center text-xs text-muted-foreground">رهگیری بسته به بسته با QR · نسخه ۱٫۰</p>
      </div>
    </main>
  );
}

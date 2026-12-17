import { Link, useNavigate, useRouterState } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { Boxes, Home, LogOut, Menu, PackageMinus, PackagePlus, ScanLine } from 'lucide-react';
import { cn } from '@project/components/lib/utils';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@project/components/ui/select';
import { clearToken, useSession } from '../lib/session';
import { ROLE_NAMES, type Role } from '../lib/constants';
import { signOut } from '../lib/auth.functions';
import { useConfirm } from './useConfirm';
import { ChangePassword } from './ChangePassword';
import { InstallPrompt, OfflineBanner } from './PwaBits';

const TABS: { to: string; label: string; icon: typeof Home; roles: Role[] }[] = [
  { to: '/', label: 'خانه', icon: Home, roles: ['admin', 'keeper', 'branch', 'viewer'] },
  { to: '/stock', label: 'موجودی', icon: Boxes, roles: ['admin', 'keeper', 'branch', 'viewer'] },
  { to: '/receive', label: 'ورود', icon: PackagePlus, roles: ['admin', 'keeper', 'branch'] },
  { to: '/out', label: 'خروج', icon: PackageMinus, roles: ['admin', 'keeper', 'branch'] },
  { to: '/scan', label: 'اسکن', icon: ScanLine, roles: ['admin', 'keeper', 'branch', 'viewer'] },
  { to: '/more', label: 'بیشتر', icon: Menu, roles: ['admin', 'keeper', 'viewer', 'branch'] },
];

export function AppShell({ children }: { children: ReactNode }) {
  const { me, loc, setLoc, token } = useSession();
  const path = useRouterState({ select: s => s.location.pathname });
  const nav = useNavigate();
  const [dialog, ask] = useConfirm();
  const tabs = TABS.filter(t => t.roles.includes(me.role));
  const logout = () =>
    ask({
      title: 'از حساب خارج می‌شوید؟',
      confirm: 'خروج',
      onConfirm: async () => {
        await signOut({ data: { token } }).catch(() => {});
        clearToken();
        nav({ to: '/login' });
      },
    });

  return (
    <div className="min-h-dvh">
      <header className="no-print sticky top-0 z-30 border-b bg-card/95 pt-[env(safe-area-inset-top)] backdrop-blur">
        <OfflineBanner />
        <div className="mx-auto flex max-w-2xl items-center justify-between lg:max-w-6xl gap-2 px-4 py-2.5">
          <div className="flex min-w-0 items-center gap-2.5">
            <span aria-hidden className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl bg-primary text-base font-extrabold text-primary-foreground">
              {me.name.trim().charAt(0)}
            </span>
          <div className="min-w-0">
            <b className="block truncate text-[17px] font-extrabold">انبار دارویی</b>
            <small className="block truncate text-xs text-muted-foreground">
              {me.name} · {me.roleTitle ?? ROLE_NAMES[me.role]}
            </small>
          </div>
          </div>
          <div className="flex min-w-0 items-center gap-2">
            <Select value={loc} onValueChange={setLoc}>
              <SelectTrigger className="h-12 w-[150px] min-w-0 rounded-2xl border-[1.5px] sm:w-[200px]" aria-label="محل جاری">
                <SelectValue />
              </SelectTrigger>
              <SelectContent dir="rtl">
                {me.allowed.map(l => (
                  <SelectItem key={l.id} value={l.id}>
                    {l.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <button onClick={logout} aria-label="خروج از حساب" className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl border-[1.5px] text-muted-foreground">
              <LogOut className="h-5 w-5 -scale-x-100" />
            </button>
          </div>
        </div>
      </header>
      {me.mustChangePassword && <ChangePassword forced />}
      <main className="print-area mx-auto max-w-2xl px-4 pb-32 pt-4 lg:max-w-6xl lg:px-8">{children}</main>
      <nav className="no-print fixed inset-x-0 bottom-0 z-30 border-t bg-card pb-[env(safe-area-inset-bottom)]">
        <div className="mx-auto flex max-w-2xl gap-1 p-1.5 lg:max-w-3xl">
          {tabs.map(t => {
            const on = t.to === '/' ? path === '/' : path.startsWith(t.to);
            return (
              <Link
                key={t.to}
                to={t.to}
                aria-current={on ? 'page' : undefined}
                className={cn(
                  'relative flex min-h-[62px] min-w-0 flex-1 select-none flex-col items-center justify-center gap-0.5 rounded-2xl text-[12px] font-semibold transition active:scale-95 [-webkit-tap-highlight-color:transparent]',
                  on ? 'bg-secondary text-primary' : 'text-muted-foreground',
                )}
              >
                {on && <span aria-hidden className="absolute top-0 h-1 w-8 rounded-b-full bg-primary" />}
                <t.icon className="h-[22px] w-[22px]" strokeWidth={on ? 2.4 : 1.8} />
                {t.label}
              </Link>
            );
          })}
        </div>
      </nav>
      <InstallPrompt />
      {dialog}
    </div>
  );
}

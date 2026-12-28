import { Link, useNavigate, useRouterState } from '@tanstack/react-router';
import { useEffect, useState, type ReactNode } from 'react';
import { Bell, ChevronDown, Home, LogOut, UserRound, PanelRightClose, PanelRightOpen, Search } from 'lucide-react';
import { cn } from '@project/components/lib/utils';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@project/components/ui/select';
import { clearToken, useSession } from '../lib/session';
import { ROLE_NAMES } from '../lib/constants';
import { isActive, menuFor, tabsFor, type NavUser } from '../lib/nav';
import { signOut } from '../lib/auth.functions';
import { useConfirm } from './useConfirm';
import { ChangePassword } from './ChangePassword';
import { InstallPrompt, OfflineBanner } from './PwaBits';
import { UpdateNotice } from './UpdateNotice';
import { CommandPalette } from './CommandPalette';
import { useQuery } from '@tanstack/react-query';
import { listNotifications } from '../lib/compliance.functions';
import { fa } from '../lib/jalali';

/** Bell with the unread count; opens the notifications page. */
function NotificationBell() {
  const { q } = useSession();
  const list = useQuery({ queryKey: ['notifications'], queryFn: () => listNotifications({ data: { token: q.token } }), refetchInterval: 120_000 });
  const unread = (list.data ?? []).filter(n => !n.read).length;
  return (
    <Link to="/more/notifications" aria-label={unread ? `اعلان‌ها، ${fa(unread)} خوانده‌نشده` : 'اعلان‌ها'} className="relative grid h-[52px] w-[52px] shrink-0 place-items-center rounded-xl border text-foreground transition hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
      <Bell aria-hidden className="h-5 w-5" />
      {unread > 0 && (
        <span aria-hidden className="absolute -left-1 -top-1 grid h-5 min-w-5 place-items-center rounded-full bg-destructive px-1 text-[11px] font-bold leading-none text-destructive-foreground">
          {unread > 99 ? '۹۹+' : fa(unread)}
        </span>
      )}
    </Link>
  );
}

const SIDEBAR_KEY = 'vet_sidebar';

export function AppShell({ children }: { children: ReactNode }) {
  const { me } = useSession();
  const [collapsed, setCollapsed] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  useEffect(() => {
    setCollapsed(localStorage.getItem(SIDEBAR_KEY) === '1');
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen(v => !v);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  const toggle = () =>
    setCollapsed(v => {
      localStorage.setItem(SIDEBAR_KEY, v ? '0' : '1');
      return !v;
    });
  const user: NavUser = { role: me.role, canConsume: me.canConsume, canRequest: me.canRequest, permissions: me.permissions };

  return (
    <div className="min-h-dvh lg:flex">
      <Sidebar user={user} collapsed={collapsed} onToggle={toggle} onSearch={() => setPaletteOpen(true)} />
      <div className="min-w-0 flex-1">
        <TopBar onSearch={() => setPaletteOpen(true)} />
        {me.mustChangePassword && <ChangePassword forced />}
        <main id="main" className="print-area mx-auto max-w-2xl px-4 pb-32 pt-4 lg:max-w-5xl lg:px-8 lg:pb-12">{children}</main>
      </div>
      <BottomNav user={user} />
      <CommandPalette open={paletteOpen} onOpenChange={setPaletteOpen} user={user} />
      <InstallPrompt />
      <UpdateNotice />
    </div>
  );
}

function useLogout() {
  const { token } = useSession();
  const nav = useNavigate();
  const [dialog, ask] = useConfirm();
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
  return [dialog, logout] as const;
}

function TopBar({ onSearch }: { onSearch: () => void }) {
  const { me, loc, setLoc } = useSession();
  const [dialog, logout] = useLogout();
  return (
    <header className="no-print sticky top-0 z-30 border-b border-border/60 bg-background/80 pt-[env(safe-area-inset-top)] backdrop-blur-xl">
      <OfflineBanner />
      <div className="mx-auto flex max-w-2xl items-center justify-between gap-2 px-4 py-2 lg:max-w-5xl lg:px-8">
        <div className="flex min-w-0 flex-1 items-center gap-2.5 lg:hidden">
          <span aria-hidden className="grid h-[52px] w-[52px] shrink-0 place-items-center rounded-2xl bg-gradient-to-br from-primary to-primary/70 text-sm font-extrabold text-primary-foreground shadow-sm">
            {me.name.trim().charAt(0)}
          </span>
          <div className="min-w-0">
            <b className="block truncate text-[15px] font-extrabold">انبار دارویی</b>
            <small className="block truncate text-xs text-muted-foreground">{me.roleTitle ?? ROLE_NAMES[me.role]}</small>
          </div>
        </div>
        <button type="button" onClick={onSearch} className="hidden h-11 min-w-0 max-w-sm flex-1 items-center gap-2 rounded-xl border bg-background px-3 text-sm text-muted-foreground lg:flex">
          <Search aria-hidden className="h-4 w-4" /> جستجوی صفحه‌ها
          <kbd dir="ltr" className="ms-auto rounded-md border bg-card px-1.5 font-mono text-[11px] text-foreground">Ctrl K</kbd>
        </button>
        <div className="flex shrink-0 items-center gap-1.5">
          <Select value={loc} onValueChange={setLoc}>
            <SelectTrigger className="h-[52px] w-[124px] min-w-0 rounded-xl border sm:w-[200px] text-sm" aria-label="محل جاری">
              <SelectValue />
            </SelectTrigger>
            <SelectContent dir="rtl">
              {me.allowed.map(l => (
                <SelectItem key={l.id} value={l.id}>{l.name}</SelectItem>
              ))}
            </SelectContent>
          </Select>
          <NotificationBell />
          <button type="button" onClick={logout} aria-label="خروج از حساب" className="grid h-[52px] w-[52px] shrink-0 place-items-center rounded-xl border text-foreground transition hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            <LogOut aria-hidden className="h-5 w-5 -scale-x-100" />
          </button>
        </div>
      </div>
      {dialog}
    </header>
  );
}

function useLocationState() {
  return useRouterState({ select: s => ({ path: s.location.pathname, search: s.location.search as Record<string, unknown> }) });
}

function Sidebar({ user, collapsed, onToggle, onSearch }: { user: NavUser; collapsed: boolean; onToggle: () => void; onSearch: () => void }) {
  const { me } = useSession();
  const { path, search } = useLocationState();
  const [closed, setClosed] = useState<Record<string, boolean>>({});
  const home = { to: '/' };
  return (
    <aside aria-label="منوی اصلی" className={cn('no-print sticky top-0 hidden h-dvh shrink-0 flex-col border-l border-border/60 bg-card transition-[width] lg:flex', collapsed ? 'w-[76px]' : 'w-[272px]')}>
      <div className="flex items-center gap-2 border-b p-3">
        <span aria-hidden className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-primary font-extrabold text-primary-foreground">{me.name.trim().charAt(0)}</span>
        {!collapsed && (
          <div className="min-w-0 flex-1">
            <b className="block truncate">انبار دارویی</b>
            <small className="block truncate text-xs text-muted-foreground">{me.name} · {me.roleTitle ?? ROLE_NAMES[me.role]}</small>
          </div>
        )}
        <button type="button" onClick={onToggle} aria-label={collapsed ? 'باز کردن منو' : 'جمع کردن منو'} aria-expanded={!collapsed} className="grid h-10 w-10 shrink-0 place-items-center rounded-xl text-muted-foreground hover:bg-muted">
          {collapsed ? <PanelRightOpen aria-hidden className="h-5 w-5" /> : <PanelRightClose aria-hidden className="h-5 w-5" />}
        </button>
      </div>
      <nav className="flex-1 space-y-1 overflow-y-auto p-2">
        {collapsed && (
          <button type="button" onClick={onSearch} aria-label="جستجوی صفحه‌ها" className="grid h-11 w-full place-items-center rounded-xl text-muted-foreground hover:bg-muted">
            <Search aria-hidden className="h-5 w-5" />
          </button>
        )}
        <SideLink to="/" label="خانه" icon={Home} active={isActive(home, path, search)} collapsed={collapsed} />
        {menuFor(user).map(c => {
          const open = collapsed || !closed[c.key];
          return (
            <div key={c.key} className="pt-2">
              {!collapsed && (
                <button type="button" onClick={() => setClosed(s => ({ ...s, [c.key]: !s[c.key] }))} aria-expanded={open} className="flex h-9 w-full items-center gap-2 rounded-lg px-2 text-xs font-bold text-muted-foreground hover:bg-muted">
                  <c.icon aria-hidden className="h-4 w-4" /> {c.title}
                  <ChevronDown aria-hidden className={cn('ms-auto h-4 w-4 transition', !open && 'rotate-90')} />
                </button>
              )}
              {open && c.pages.map(p => <SideLink key={p.key} to={p.to} search={p.search} label={p.title} icon={p.icon} active={isActive(p, path, search)} collapsed={collapsed} />)}
            </div>
          );
        })}
        <SideLink to="/more" label="حساب و ظاهر" icon={UserRound} active={path === '/more'} collapsed={collapsed} />
      </nav>
    </aside>
  );
}

function SideLink({ to, search, label, icon: Icon, active, collapsed }: { to: string; search?: Record<string, string>; label: string; icon: typeof Search; active: boolean; collapsed: boolean }) {
  return (
    <Link
      to={to as never}
      search={search as never}
      aria-current={active ? 'page' : undefined}
      title={collapsed ? label : undefined}
      aria-label={collapsed ? label : undefined}
      className={cn('flex h-[52px] items-center gap-3 rounded-xl px-3 text-sm font-semibold transition', collapsed && 'justify-center px-0', active ? 'bg-primary/10 text-primary' : 'text-foreground/75 hover:bg-muted hover:text-foreground')}
    >
      <Icon aria-hidden className="h-5 w-5 shrink-0" />
      {!collapsed && <span className="truncate">{label}</span>}
    </Link>
  );
}

function BottomNav({ user }: { user: NavUser }) {
  const { path, search } = useLocationState();
  const tabs = tabsFor(user);
  return (
    <nav aria-label="نوار پایین" className="no-print fixed inset-x-0 bottom-0 z-30 px-3 pb-[max(.75rem,env(safe-area-inset-bottom))] lg:hidden">
      <div className="mx-auto flex max-w-md gap-1 rounded-[22px] border border-border/70 bg-card/90 p-1.5 shadow-md backdrop-blur-xl">
        {tabs.map(t => {
          const on = isActive(t, path, search);
          return (
            <Link
              key={t.key}
              to={t.to as never}
              search={t.search as never}
              aria-current={on ? 'page' : undefined}
              className={cn(
                'relative flex min-h-[56px] min-w-0 flex-1 select-none flex-col items-center justify-center gap-0.5 rounded-2xl text-[11.5px] font-semibold transition active:scale-95',
                on ? 'bg-primary text-primary-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground',
              )}
            >
                            <t.icon aria-hidden className="h-[22px] w-[22px]" strokeWidth={on ? 2.4 : 1.8} />
              <span className="max-w-full truncate px-0.5">{t.label}</span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
}

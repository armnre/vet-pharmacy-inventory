import { createFileRoute, Link, useNavigate } from '@tanstack/react-router';
import { useEffect, useState } from 'react';
import { ChevronDown, ChevronLeft, HelpCircle, LogOut, Monitor, Moon, Search, Sun } from 'lucide-react';
import { cn } from '@project/components/lib/utils';
import { clearToken, useSession } from '../../../lib/session';
import { ROLE_NAMES } from '../../../lib/constants';
import { menuFor, searchPages, type NavPage, type NavUser } from '../../../lib/nav';
import { signOut } from '../../../lib/auth.functions';
import { useConfirm } from '../../../components/useConfirm';
import { Section } from '../../../components/ui-bits';
import { EmptyState } from '../../../components/ds';
import { ChangePassword } from '../../../components/ChangePassword';

const HELP = [
  ['ورود کالا', 'از «ورود کالا» دارو، بچ، انقضا و تعداد را ثبت کنید و برچسب‌های QR را چاپ کنید.'],
  ['مصرف و ارسال', 'در «ثبت مصرف» بسته‌ها را اسکن کنید. داروی منقضی یا فراخوان‌شده خودکار رد می‌شود.'],
  ['دریافت جعبه', 'QR جعبه را اسکن و بسته‌ها را یکی‌یکی یا یکجا تأیید کنید؛ کسری خودکار ثبت می‌شود.'],
  ['انبارگردانی', 'از صفحه انبارگردانی شروع کنید، همه بسته‌ها را اسکن کنید و مغایرت‌ها را بررسی و اعمال کنید.'],
];

export const Route = createFileRoute('/_app/more/')({ component: More });

function More() {
  const { me } = useSession();
  const user: NavUser = { role: me.role, canConsume: me.canConsume, canRequest: me.canRequest, permissions: me.permissions };
  const [q, setQ] = useState('');
  return (
    <div>
      <Profile />
      <div className="relative mt-5">
        <Search aria-hidden className="pointer-events-none absolute right-4 top-1/2 h-5 w-5 -translate-y-1/2 text-muted-foreground" />
        <input type="search" value={q} onChange={e => setQ(e.target.value)} aria-label="جستجوی صفحه‌ها" placeholder="جستجوی صفحه‌ها" className="h-[52px] w-full rounded-xl border border-input shadow-sm focus-visible:ring-2 focus-visible:ring-primary/30 bg-card pe-4 ps-12 text-[15px]" />
      </div>
      {q.trim() ? <Results user={user} q={q} /> : <Categories user={user} />}
      <Section title="حساب کاربری">
        <ChangePassword />
      </Section>
      <ThemePicker />
      <Help />
    </div>
  );
}

function PageLink({ p }: { p: NavPage }) {
  return (
    <Link to={p.to as never} search={p.search as never} className="flex min-h-14 items-center gap-3 rounded-xl px-3 py-2.5 transition hover:bg-muted active:scale-[.99]">
      <span aria-hidden className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-secondary text-secondary-foreground">
        <p.icon className="h-5 w-5" />
      </span>
      <span className="min-w-0 flex-1">
        <b className="block text-[15px]">{p.title}</b>
        <span className="block truncate text-caption text-muted-foreground">{p.desc}</span>
      </span>
      <ChevronLeft aria-hidden className="h-5 w-5 shrink-0 text-muted-foreground" />
    </Link>
  );
}

function Results({ user, q }: { user: NavUser; q: string }) {
  const list = searchPages(user, q);
  if (!list.length) return <div className="mt-4"><EmptyState icon={Search} title="صفحه‌ای پیدا نشد">عبارت دیگری را امتحان کنید.</EmptyState></div>;
  return <div className="mt-4 rounded-2xl border border-border/80 bg-card p-1.5">{list.map(p => <PageLink key={p.key} p={p} />)}</div>;
}

function Categories({ user }: { user: NavUser }) {
  const [closed, setClosed] = useState<Record<string, boolean>>({});
  return (
    <div className="mt-4 grid grid-cols-1 gap-3 lg:grid-cols-2 lg:items-start">
      {menuFor(user).map(c => {
        const open = !closed[c.key];
        const id = `cat-${c.key}`;
        return (
          <section key={c.key} className="min-w-0 overflow-hidden rounded-2xl border border-border/80 bg-card shadow-sm">
            <h2>
              <button type="button" aria-expanded={open} aria-controls={id} onClick={() => setClosed(s => ({ ...s, [c.key]: !s[c.key] }))} className="flex min-h-16 w-full items-center gap-3 rounded-xl p-3 text-right">
                <span aria-hidden className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-primary/10 text-primary ring-1 ring-primary/10">
                  <c.icon className="h-5 w-5" />
                </span>
                <span className="min-w-0 flex-1">
                  <b className="block text-heading">{c.title}</b>
                  <span className="block truncate text-caption text-muted-foreground">{c.desc}</span>
                </span>
                <ChevronDown aria-hidden className={cn('h-5 w-5 shrink-0 text-muted-foreground transition', !open && 'rotate-90')} />
              </button>
            </h2>
            {open && <div id={id} className="border-t p-1.5">{c.pages.map(p => <PageLink key={p.key} p={p} />)}</div>}
          </section>
        );
      })}
    </div>
  );
}

function Profile() {
  const { me, token } = useSession();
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
  return (
    <div className="rounded-2xl border bg-card p-5 shadow-sm">
      <div className="flex items-center gap-4">
        <span className="grid h-14 w-14 shrink-0 place-items-center rounded-2xl bg-gradient-to-br from-primary to-primary/70 text-2xl font-extrabold text-primary-foreground shadow-sm">{me.name.trim().charAt(0)}</span>
        <div className="min-w-0 flex-1">
          <b className="block truncate text-lg">{me.name}</b>
          <span className="text-sm text-muted-foreground">{me.roleTitle ?? ROLE_NAMES[me.role]} · {me.allowed.length.toLocaleString('fa-IR')} محل مجاز</span>
        </div>
      </div>
      <button onClick={logout} className="mt-4 flex h-12 w-full items-center justify-center gap-2 rounded-xl border border-input shadow-sm focus-visible:ring-2 focus-visible:ring-primary/30 text-sm font-semibold transition active:scale-[.98]">
        <LogOut className="h-4 w-4 -scale-x-100" /> خروج از حساب
      </button>
      {dialog}
    </div>
  );
}

const THEMES = [
  { v: 'light', label: 'روشن', icon: Sun },
  { v: 'dark', label: 'تیره', icon: Moon },
  { v: 'system', label: 'خودکار', icon: Monitor },
] as const;

function ThemePicker() {
  const [theme, setTheme] = useState<string>('system');
  useEffect(() => {
    setTheme(localStorage.getItem('vet_theme') ?? 'system');
  }, []);
  const pick = (v: string) => {
    setTheme(v);
    localStorage.setItem('vet_theme', v);
    const dark = v === 'dark' || (v === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
    document.documentElement.classList.toggle('dark', dark);
  };
  return (
    <Section title="ظاهر">
      <div role="radiogroup" className="grid grid-cols-3 gap-2 rounded-2xl border border-border/80 bg-card p-1.5">
        {THEMES.map(t => (
          <button key={t.v} role="radio" aria-checked={theme === t.v} onClick={() => pick(t.v)} className={cn('flex h-12 items-center justify-center gap-1.5 rounded-xl text-sm font-semibold transition', theme === t.v ? 'bg-primary text-primary-foreground' : 'text-muted-foreground')}>
            <t.icon className="h-4 w-4" /> {t.label}
          </button>
        ))}
      </div>
    </Section>
  );
}

function Help() {
  return (
    <Section title="راهنمای سریع">
      <div className="divide-y rounded-2xl border border-border/80 bg-card">
        {HELP.map(([q, a]) => (
          <details key={q} className="group p-4">
            <summary className="flex cursor-pointer list-none items-center gap-2 font-semibold">
              <HelpCircle className="h-4 w-4 text-primary" /> {q}
              <ChevronLeft className="ms-auto h-4 w-4 text-muted-foreground transition group-open:-rotate-90" />
            </summary>
            <p className="mt-2 text-sm leading-7 text-muted-foreground">{a}</p>
          </details>
        ))}
      </div>
    </Section>
  );
}

import { createFileRoute, Link, useNavigate } from '@tanstack/react-router';
import { useEffect, useState } from 'react';
import { Factory, Printer, UserCog, Bell, KeyRound, Receipt, ShieldAlert, ShoppingCart, Thermometer, Truck, BarChart3, ChevronLeft, HelpCircle, LogOut, Map as MapIcon, MapPin, Monitor, Moon, Pill, Radius, SlidersHorizontal, Sun, Users } from 'lucide-react';
import { cn } from '@project/components/lib/utils';
import { clearToken, useSession } from '../../../lib/session';
import { ROLE_NAMES, type Role } from '../../../lib/constants';
import { signOut } from '../../../lib/auth.functions';
import { useConfirm } from '../../../components/useConfirm';
import { Section } from '../../../components/ui-bits';
import { ChangePassword } from '../../../components/ChangePassword';

const LINKS: { to: string; title: string; desc: string; icon: typeof Users; roles: Role[] }[] = [
  { to: '/more/reports', title: 'گزارش‌ها و اکسل', desc: 'موجودی، گردش، انقضا، کمبود، جعبه‌ها، فراخوان، انبارگردانی', icon: BarChart3, roles: ['admin', 'keeper', 'viewer'] },
  { to: '/more/notifications', title: 'اعلان‌ها', desc: 'کمبود، انقضای نزدیک، هشدار دمای یخچال', icon: Bell, roles: ['admin', 'keeper', 'branch', 'viewer'] },
  { to: '/more/purchasing', title: 'خرید', desc: 'سفارش خرید و پیشنهاد سفارش بر اساس نقطهٔ سفارش', icon: ShoppingCart, roles: ['admin', 'keeper', 'viewer'] },
  { to: '/more/invoices', title: 'فاکتورهای خرید', desc: 'رسیدهای ورود با فاکتور، اقلام و تصویر فاکتور', icon: Receipt, roles: ['admin', 'keeper', 'viewer'] },
  { to: '/more/manufacturers', title: 'شرکت‌های سازنده', desc: 'برند دارو، مثلاً رویان‌دارو', icon: Factory, roles: ['admin', 'keeper', 'viewer'] },
  { to: '/more/suppliers', title: 'تامین‌کنندگان / فروشندگان', desc: 'شرکت‌های پخش و فروشندگان؛ روی هر بچ', icon: Truck, roles: ['admin', 'keeper', 'viewer'] },
  { to: '/more/controlled', title: 'داروهای تحت کنترل', desc: 'دفتر موجودی و گردش بسته‌به‌بسته', icon: ShieldAlert, roles: ['admin', 'keeper', 'viewer'] },
  { to: '/more/cold-chain', title: 'زنجیرهٔ سرد', desc: 'ثبت دمای یخچال و هشدار خارج از ۲ تا ۸ درجه', icon: Thermometer, roles: ['admin', 'keeper', 'branch', 'viewer'] },
  { to: '/more/labels', title: 'چاپ مجدد برچسب QR', desc: 'تکی با سریال یا گروهی برای یک بچ', icon: Printer, roles: ['admin', 'keeper'] },
  { to: '/more/items', title: 'کاتالوگ داروها', desc: 'حداقل موجودی، شرایط نگهداری، دوره منع مصرف', icon: Pill, roles: ['admin', 'keeper'] },
  { to: '/more/users', title: 'کاربران', desc: 'ساخت، ویرایش و غیرفعال‌سازی، نقش و محل‌ها', icon: Users, roles: ['admin'] },
  { to: '/more/roles', title: 'نقش‌ها', desc: 'دامپزشک، کارگر، مدیر مزرعه؛ مجوزها و تیک محدوده', icon: UserCog, roles: ['admin'] },
  { to: '/more/locations', title: 'شعب و محل‌ها', desc: 'انبار، محل نگهداری، شعبه، مزرعه', icon: MapPin, roles: ['admin'] },
  { to: '/more/settings', title: 'تنظیمات سیستم', desc: 'آستانهٔ انقضا، تایید معدوم‌سازی، ارزش موجودی، موقعیت مکانی', icon: SlidersHorizontal, roles: ['admin'] },
  { to: '/more/geofences', title: 'محدوده‌ها', desc: 'نقطه و شعاع روی نقشه؛ برای سایت و نقش', icon: Radius, roles: ['admin'] },
  { to: '/more/api-keys', title: 'کلیدهای API', desc: 'اتصال حسابداری و سامانه‌های دیگر', icon: KeyRound, roles: ['admin'] },
  { to: '/map', title: 'نقشهٔ عملیات', desc: 'مکان لحظهٔ ثبت عملیات، هیت‌مپ و رویدادهای خارج از محدوده', icon: MapIcon, roles: ['admin', 'viewer'] },
];

const HELP = [
  ['ورود کالا', 'از تب «ورود» دارو، بچ، انقضا و تعداد را ثبت کنید و برچسب‌های QR را چاپ کنید.'],
  ['مصرف و ارسال', 'در تب «خروج» بسته‌ها را اسکن کنید. داروی منقضی یا فراخوان‌شده خودکار مسدود می‌شود.'],
  ['دریافت جعبه', 'QR جعبه را اسکن و بسته‌ها را یکی‌یکی یا یکجا تایید کنید؛ کسری خودکار ثبت می‌شود.'],
  ['انبارگردانی', 'از صفحه موجودی شروع کنید، همه بسته‌ها را اسکن کنید و مغایرت‌ها را بررسی و اعمال کنید.'],
];

export const Route = createFileRoute('/_app/more/')({ component: More });

function More() {
  const { me } = useSession();
  const links = LINKS.filter(l => l.roles.includes(me.role));
  return (
    <div>
      <Profile />
      {links.length > 0 && (
        <Section title="مدیریت">
          <div className="grid gap-2.5 lg:grid-cols-2">
            {links.map(l => (
              <Link key={l.to} to={l.to} className="flex items-center gap-4 rounded-[18px] border bg-card p-4 shadow-sm transition active:scale-[.99]">
                <div className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-secondary text-primary">
                  <l.icon className="h-6 w-6" />
                </div>
                <div className="min-w-0 flex-1">
                  <b className="block">{l.title}</b>
                  <span className="text-sm text-muted-foreground">{l.desc}</span>
                </div>
                <ChevronLeft className="h-5 w-5 shrink-0 text-muted-foreground" />
              </Link>
            ))}
          </div>
        </Section>
      )}
      <Section title="حساب کاربری">
        <ChangePassword />
      </Section>
      <ThemePicker />
      <Help />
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
    <div className="rounded-[22px] bg-primary p-5 text-primary-foreground shadow-md">
      <div className="flex items-center gap-4">
        <span className="grid h-14 w-14 shrink-0 place-items-center rounded-2xl bg-primary-foreground/15 text-2xl font-extrabold">{me.name.trim().charAt(0)}</span>
        <div className="min-w-0 flex-1">
          <b className="block truncate text-lg">{me.name}</b>
          <span className="text-sm opacity-85">{me.roleTitle ?? ROLE_NAMES[me.role]} · {me.allowed.length.toLocaleString('fa-IR')} محل مجاز</span>
        </div>
      </div>
      <button onClick={logout} className="mt-4 flex h-11 w-full items-center justify-center gap-2 rounded-2xl bg-primary-foreground/15 text-sm font-semibold transition active:scale-[.98]">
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
      <div role="radiogroup" className="grid grid-cols-3 gap-2 rounded-[18px] border bg-card p-1.5">
        {THEMES.map(t => (
          <button key={t.v} role="radio" aria-checked={theme === t.v} onClick={() => pick(t.v)} className={cn('flex h-12 items-center justify-center gap-1.5 rounded-xl text-sm font-semibold transition', theme === t.v ? 'bg-secondary text-primary' : 'text-muted-foreground')}>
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
      <div className="divide-y rounded-[18px] border bg-card">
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

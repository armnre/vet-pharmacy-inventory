import { createFileRoute, Link } from '@tanstack/react-router';
import { BarChart3, ChevronLeft, MapPin, Pill, Users } from 'lucide-react';
import { useSession } from '../../../lib/session';
import type { Role } from '../../../lib/constants';

const LINKS: { to: string; title: string; desc: string; icon: typeof Users; roles: Role[] }[] = [
  { to: '/more/reports', title: 'گزارش‌ها و اکسل', desc: 'موجودی، گردش، انقضا، کمبود، جعبه‌ها، فراخوان، انبارگردانی', icon: BarChart3, roles: ['admin', 'keeper', 'viewer'] },
  { to: '/more/items', title: 'کاتالوگ داروها', desc: 'حداقل موجودی، شرایط نگهداری، دوره منع مصرف', icon: Pill, roles: ['admin', 'keeper'] },
  { to: '/more/users', title: 'کاربران', desc: 'ساخت، ویرایش و غیرفعال‌سازی، نقش و محل‌ها', icon: Users, roles: ['admin'] },
  { to: '/more/locations', title: 'شعب و محل‌ها', desc: 'انبار، محل نگهداری، شعبه، مزرعه', icon: MapPin, roles: ['admin'] },
];

export const Route = createFileRoute('/_app/more/')({ component: More });

function More() {
  const { me } = useSession();
  const links = LINKS.filter(l => l.roles.includes(me.role));
  return (
    <div className="space-y-3">
      {links.map(l => (
        <Link key={l.to} to={l.to} className="flex items-center gap-4 rounded-[18px] border bg-card p-4 shadow-sm transition active:scale-[.99]">
          <div className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-secondary text-primary">
            <l.icon className="h-6 w-6" />
          </div>
          <div className="min-w-0 flex-1">
            <b className="block">{l.title}</b>
            <span className="text-sm text-muted-foreground">{l.desc}</span>
          </div>
          <ChevronLeft className="h-5 w-5 text-muted-foreground" />
        </Link>
      ))}
      {!links.length && <p className="text-center text-sm text-muted-foreground">بخش دیگری برای نقش شما وجود ندارد.</p>}
    </div>
  );
}

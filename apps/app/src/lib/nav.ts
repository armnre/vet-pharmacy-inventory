import {
  Activity, BarChart3, Bell, BookOpen, Boxes, ClipboardList, Factory, Home, KeyRound, Map as MapIcon, MapPin, Menu, PackageCheck, PackageMinus,
  PackagePlus, Pill, Printer, Radius, Receipt, ScanLine, Send, Settings2, ShieldAlert, ShoppingCart, SlidersHorizontal,
  Syringe, Thermometer, Truck, Upload, UserCog, Users, Warehouse, type LucideIcon,
} from 'lucide-react';
import type { Role } from './constants';

/** What the menu needs to know about the signed-in user. Dynamic roles carry their base role plus the two ticks. */
export type NavUser = { role: Role; canConsume?: boolean; canRequest?: boolean };

export type CategoryKey = 'ops' | 'supply' | 'reports' | 'admin';
export type NavPage = {
  key: string;
  to: string;
  search?: Record<string, string>;
  title: string;
  desc: string;
  icon: LucideIcon;
  category: CategoryKey;
  roles: Role[];
  /** Extra permission from a dynamic role. */
  needs?: 'consume' | 'request';
  keywords?: string;
};

export const CATEGORIES: { key: CategoryKey; title: string; desc: string; icon: LucideIcon }[] = [
  { key: 'ops', title: 'عملیات انبار', desc: 'موجودی، ورود، مصرف، جعبه‌ها و برچسب', icon: Warehouse },
  { key: 'supply', title: 'خرید و تأمین', desc: 'درخواست دارو، سفارش خرید، فاکتور و تأمین‌کننده', icon: ShoppingCart },
  { key: 'reports', title: 'گزارش‌ها', desc: 'گزارش و خروجی اکسل، اعلان‌ها و نقشه', icon: BarChart3 },
  { key: 'admin', title: 'مدیریت سامانه', desc: 'کاربران، نقش‌ها، محل‌ها و تنظیمات', icon: Settings2 },
];

const ALL: Role[] = ['admin', 'keeper', 'branch', 'viewer'];
const WRITERS: Role[] = ['admin', 'keeper', 'branch'];
const MANAGERS: Role[] = ['admin', 'keeper'];
const STAFF: Role[] = ['admin', 'keeper', 'viewer'];

export const PAGES: NavPage[] = [
  { key: 'stock', to: '/stock', title: 'موجودی', desc: 'موجودی این محل به تفکیک دارو و بچ', icon: Boxes, category: 'ops', roles: ALL, keywords: 'انبار بچ' },
  { key: 'receive', to: '/receive', title: 'ورود کالا', desc: 'ثبت داروی جدید و چاپ برچسب QR', icon: PackagePlus, category: 'ops', roles: MANAGERS, keywords: 'ورود فاکتور' },
  { key: 'use', to: '/out', search: { tab: 'use' }, title: 'ثبت مصرف', desc: 'ثبت مصرف دارو با اسکن بسته', icon: Syringe, category: 'ops', roles: WRITERS, needs: 'consume', keywords: 'خروج تزریق' },
  { key: 'send', to: '/out', search: { tab: 'send' }, title: 'ارسال جعبه', desc: 'بسته‌بندی و ارسال دارو به محل دیگر', icon: Send, category: 'ops', roles: MANAGERS, keywords: 'خروج انتقال' },
  { key: 'box-receive', to: '/receive', search: { mode: 'box' }, title: 'دریافت جعبه', desc: 'تأیید جعبه‌های رسیده', icon: PackageCheck, category: 'ops', roles: WRITERS },
  { key: 'scan', to: '/scan', title: 'اسکن', desc: 'اسکن QR بسته یا جعبه', icon: ScanLine, category: 'ops', roles: ALL, keywords: 'کیوآر بارکد' },
  { key: 'labels', to: '/more/labels', title: 'چاپ دوباره‌ی برچسب', desc: 'برچسب QR تکی یا برای یک بچ', icon: Printer, category: 'ops', roles: MANAGERS },
  { key: 'scan-diagnostics', to: '/more/scan-diagnostics', title: 'عیب‌یابی اسکن', desc: 'وضعیت دوربین، خواننده‌های QR، CSP و نسخه', icon: Activity, category: 'ops', roles: ALL, keywords: 'دوربین خطا نسخه تشخیص' },
  { key: 'cold-chain', to: '/more/cold-chain', title: 'زنجیره‌ی سرد', desc: 'ثبت دمای یخچال', icon: Thermometer, category: 'ops', roles: ALL, keywords: 'یخچال دما' },
  { key: 'controlled', to: '/more/controlled', title: 'داروهای تحت کنترل', desc: 'دفتر موجودی و گردش', icon: ShieldAlert, category: 'ops', roles: STAFF },
  { key: 'guide', to: '/more/guide', title: 'راهنمای محل‌ها و جریان کار', desc: 'گروه محل، انتقال داخلی، ارسال و دریافت', icon: BookOpen, category: 'ops', roles: ALL, keywords: 'راهنما گروه والد جریان کار geofence' },

  { key: 'request', to: '/out', search: { tab: 'requests' }, title: 'درخواست دارو از انبار', desc: 'ثبت درخواست و پیگیری وضعیت آن', icon: ClipboardList, category: 'supply', roles: ['branch'], needs: 'request' },
  { key: 'requests', to: '/out', search: { tab: 'requests' }, title: 'درخواست‌های دارو', desc: 'بررسی، تأیید و آماده‌سازی درخواست‌ها', icon: ClipboardList, category: 'supply', roles: MANAGERS },
  { key: 'purchasing', to: '/more/purchasing', title: 'سفارش خرید', desc: 'سفارش خرید و پیشنهاد سفارش', icon: ShoppingCart, category: 'supply', roles: STAFF },
  { key: 'invoices', to: '/more/invoices', title: 'فاکتورهای خرید', desc: 'فاکتورها، اقلام و تصویر فاکتور', icon: Receipt, category: 'supply', roles: STAFF },
  { key: 'suppliers', to: '/more/suppliers', title: 'تأمین‌کنندگان', desc: 'شرکت‌های پخش و فروشندگان', icon: Truck, category: 'supply', roles: STAFF },
  { key: 'manufacturers', to: '/more/manufacturers', title: 'شرکت‌های سازنده', desc: 'برند دارو', icon: Factory, category: 'supply', roles: STAFF },
  { key: 'items', to: '/more/items', title: 'فهرست داروها', desc: 'حداقل موجودی، نگهداری و دوره‌ی منع مصرف', icon: Pill, category: 'supply', roles: MANAGERS, keywords: 'کاتالوگ' },
  { key: 'import', to: '/more/import', title: 'ورود از فایل', desc: 'ورود گروهی کاتالوگ و بچ‌ها از اکسل یا CSV با ستون شرکت سازنده و تامین‌کننده', icon: Upload, category: 'supply', roles: MANAGERS, keywords: 'اکسل csv ایمپورت دسته‌ای کاتالوگ' },

  { key: 'reports', to: '/more/reports', title: 'گزارش‌ها', desc: 'گزارش موجودی، گردش، انقضا و خروجی اکسل', icon: BarChart3, category: 'reports', roles: STAFF, keywords: 'اکسل' },
  { key: 'notifications', to: '/more/notifications', title: 'اعلان‌ها', desc: 'کمبود، انقضای نزدیک و دمای یخچال', icon: Bell, category: 'reports', roles: ALL, keywords: 'هشدار' },
  { key: 'map', to: '/map', title: 'نقشه‌ی عملیات', desc: 'محل ثبت عملیات و موارد خارج از محدوده', icon: MapIcon, category: 'reports', roles: ['admin', 'viewer'] },

  { key: 'users', to: '/more/users', title: 'کاربران', desc: 'ساخت و ویرایش کاربر، نقش و محل', icon: Users, category: 'admin', roles: ['admin'] },
  { key: 'roles', to: '/more/roles', title: 'نقش‌ها', desc: 'نقش‌های سفارشی و مجوزها', icon: UserCog, category: 'admin', roles: ['admin'] },
  { key: 'locations', to: '/more/locations', title: 'شعبه‌ها و محل‌ها', desc: 'انبار، شعبه و مزرعه', icon: MapPin, category: 'admin', roles: ['admin'] },
  { key: 'settings', to: '/more/settings', title: 'تنظیمات سامانه', desc: 'انقضا، معدوم‌سازی و موقعیت مکانی', icon: SlidersHorizontal, category: 'admin', roles: ['admin'] },
  { key: 'geofences', to: '/more/geofences', title: 'محدوده‌ها', desc: 'نقطه و شعاع مجاز روی نقشه', icon: Radius, category: 'admin', roles: ['admin'] },
  { key: 'api-keys', to: '/more/api-keys', title: 'کلیدهای API', desc: 'اتصال به حسابداری و سامانه‌های دیگر', icon: KeyRound, category: 'admin', roles: ['admin'] },
];

/** A page is shown only if the base role allows it and, for dynamic roles, the matching tick is on. */
export function canSee(page: Pick<NavPage, 'roles' | 'needs'>, u: NavUser) {
  if (!page.roles.includes(u.role)) return false;
  if (page.needs === 'consume') return u.canConsume !== false;
  if (page.needs === 'request') return u.canRequest !== false;
  return true;
}

export const pagesFor = (u: NavUser) => PAGES.filter(p => canSee(p, u));
export const pageByKey = (key: string) => PAGES.find(p => p.key === key);

/** Categories with only the pages this user may open; empty categories are dropped. */
export function menuFor(u: NavUser) {
  const pages = pagesFor(u);
  return CATEGORIES.map(c => ({ ...c, pages: pages.filter(p => p.category === c.key) })).filter(c => c.pages.length > 0);
}

/** Folds Arabic letters, Persian/Arabic digits and half-spaces so «كاربر», «کاربر» and «کار بر» search alike. */
export function normalizeFa(s: string) {
  return s
    .replace(/[يى]/g, 'ی')
    .replace(/ك/g, 'ک')
    .replace(/[ة]/g, 'ه')
    .replace(/[\u064B-\u065F\u0670]/g, '')
    .replace(/[۰-۹]/g, d => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
    .replace(/[٠-٩]/g, d => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .replace(/[\u200c\s]+/g, ' ')
    .trim()
    .toLowerCase();
}

export function searchPages(u: NavUser, query: string) {
  const q = normalizeFa(query);
  const pages = pagesFor(u);
  if (!q) return pages;
  const words = q.split(' ');
  return pages.filter(p => {
    const hay = normalizeFa(`${p.title} ${p.desc} ${p.keywords ?? ''}`);
    return words.every(w => hay.includes(w));
  });
}

export type Tab = { key: string; to: string; search?: Record<string, string>; label: string; icon: LucideIcon };
const HOME: Tab = { key: 'home', to: '/', label: 'خانه', icon: Home };
const MORE: Tab = { key: 'more', to: '/more', label: 'بیشتر', icon: Menu };
const T = {
  stock: { key: 'stock', to: '/stock', label: 'موجودی', icon: Boxes },
  scan: { key: 'scan', to: '/scan', label: 'اسکن', icon: ScanLine },
  reports: { key: 'reports', to: '/more/reports', label: 'گزارش‌ها', icon: BarChart3 },
  receive: { key: 'receive', to: '/receive', label: 'ورود', icon: PackagePlus },
  out: { key: 'out', to: '/out', label: 'خروج', icon: PackageMinus },
  use: { key: 'use', to: '/out', search: { tab: 'use' }, label: 'ثبت مصرف', icon: Syringe },
  request: { key: 'request', to: '/out', search: { tab: 'requests' }, label: 'درخواست', icon: ClipboardList },
} satisfies Record<string, Tab>;

/** Mobile bottom bar: at most five items, chosen by role (and the dynamic-role ticks). */
export function tabsFor(u: NavUser): Tab[] {
  switch (u.role) {
    case 'admin':
      return [HOME, T.stock, T.scan, T.reports, MORE];
    case 'keeper':
      return [HOME, T.receive, T.out, T.scan, MORE];
    case 'viewer':
      return [HOME, T.stock, T.reports, MORE];
    default:
      return [HOME, ...(u.canConsume !== false ? [T.use] : []), ...(u.canRequest !== false ? [T.request] : []), T.scan, MORE];
  }
}

/** Whether a tab or page link matches the current location (path + `tab`/`mode` search param). */
export function isActive(item: { to: string; search?: Record<string, string> }, path: string, search: Record<string, unknown>) {
  if (item.to === '/') return path === '/';
  if (item.to === '/more') return path === '/more';
  if (!(path === item.to || path.startsWith(`${item.to}/`))) return false;
  if (!item.search) return true;
  return Object.entries(item.search).every(([k, v]) => (search[k] ?? (k === 'tab' ? 'use' : undefined)) === v);
}

import {
  Activity, BarChart3, Bell, BookOpen, Boxes, ClipboardCheck, ClipboardList, Factory, Home, KeyRound, Map as MapIcon, MapPin, Menu, PackageCheck,
  PackagePlus, Pill, Printer, Radius, Receipt, ScanLine, Send, Settings2, ShoppingCart, SlidersHorizontal,
  Syringe, Truck, Upload, UserCheck, UserCog, Users, Warehouse, type LucideIcon,
} from 'lucide-react';
import type { Role } from './constants';
import { effectivePermissions, type PermKey } from './permissions';

/** What the menu needs to know about the signed-in user. Dynamic roles carry their resolved permission matrix. */
export type NavUser = { role: Role; canConsume?: boolean; canRequest?: boolean; permissions?: string[] };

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
  /** C12: the permission a dynamic role needs to see this page (base roles always carry their own set). */
  perm?: PermKey;
  /** Legacy ticks kept for callers that pass only canConsume/canRequest. */
  needs?: 'consume' | 'request';
  keywords?: string;
};

export const CATEGORIES: { key: CategoryKey; title: string; desc: string; icon: LucideIcon }[] = [
  { key: 'ops', title: 'عملیات انبار', desc: 'انبارگردانی، ورود کالا، مصرف، ارسال، دریافت و برچسب', icon: Warehouse },
  { key: 'supply', title: 'خرید و تأمین', desc: 'درخواست دارو، سفارش خرید، فاکتور و تأمین‌کننده', icon: ShoppingCart },
  { key: 'reports', title: 'گزارش‌ها', desc: 'گزارش و خروجی اکسل، اعلان‌ها و نقشه', icon: BarChart3 },
  { key: 'admin', title: 'مدیریت سامانه', desc: 'کاربران، نقش‌ها، محل‌ها و تنظیمات', icon: Settings2 },
];

const ALL: Role[] = ['admin', 'keeper', 'branch', 'viewer'];
const WRITERS: Role[] = ['admin', 'keeper', 'branch'];
const MANAGERS: Role[] = ['admin', 'keeper'];
const STAFF: Role[] = ['admin', 'keeper', 'viewer'];

export const PAGES: NavPage[] = [
  { key: 'stock', perm: 'stock-view', to: '/stock', title: 'انبارگردانی', desc: 'موجودی و شمارش این محل به تفکیک دارو و بچ', icon: Boxes, category: 'ops', roles: ALL, keywords: 'انبار بچ شمارش مغایرت' },
  { key: 'receive', perm: 'receive-goods', to: '/goods-in', title: 'ورود کالا', desc: 'ثبت با فاکتور یا تک‌قلم و چاپ برچسب QR', icon: PackagePlus, category: 'ops', roles: MANAGERS, keywords: 'ورود فاکتور رسید تک‌قلم' },
  { key: 'use', perm: 'consume', to: '/use', title: 'ثبت مصرف', desc: 'ثبت مصرف دارو با اسکن بسته', icon: Syringe, category: 'ops', roles: WRITERS, needs: 'consume', keywords: 'خروج تزریق مصرف' },
  { key: 'send', perm: 'send', to: '/send', title: 'ارسال جعبه', desc: 'بسته‌بندی و ارسال دارو به محل دیگر', icon: Send, category: 'ops', roles: MANAGERS, keywords: 'خروج انتقال حواله' },
  { key: 'box-receive', perm: 'box-receive', to: '/receive', search: { mode: 'box' }, title: 'دریافت جعبه', desc: 'تأیید جعبه‌های رسیده و ثبت مغایرت', icon: PackageCheck, category: 'ops', roles: WRITERS, keywords: 'ورود جعبه مغایرت' },
  { key: 'scan', perm: 'scan', to: '/scan', title: 'اسکن', desc: 'اسکن QR بسته یا جعبه', icon: ScanLine, category: 'ops', roles: ALL, keywords: 'کیوآر بارکد' },
  { key: 'labels', perm: 'labels', to: '/more/labels', title: 'چاپ دوباره‌ی برچسب', desc: 'برچسب QR تکی یا برای یک بچ', icon: Printer, category: 'ops', roles: MANAGERS },
  { key: 'scan-diagnostics', perm: 'scan', to: '/more/scan-diagnostics', title: 'عیب‌یابی اسکن', desc: 'وضعیت دوربین، خواننده‌های QR، CSP و نسخه', icon: Activity, category: 'ops', roles: ALL, keywords: 'دوربین خطا نسخه تشخیص' },
  { key: 'attendance', perm: 'attendance.self', to: '/attendance', title: 'حضور', desc: 'ثبت حضور و خروج با اسکن QR محل', icon: UserCheck, category: 'ops', roles: ['keeper', 'branch'], keywords: 'حضور غیاب تردد ورود خروج کارکرد' },
  { key: 'guide', perm: 'guide', to: '/more/guide', title: 'راهنمای محل‌ها و جریان کار', desc: 'گروه محل، انتقال داخلی، ارسال و دریافت', icon: BookOpen, category: 'ops', roles: ALL, keywords: 'راهنما گروه والد جریان کار geofence' },

  { key: 'request', perm: 'request', to: '/requests', title: 'درخواست دارو از انبار', desc: 'ثبت درخواست و پیگیری وضعیت آن', icon: ClipboardList, category: 'supply', roles: ['branch'], needs: 'request', keywords: 'درخواست دارو' },
  { key: 'requests', perm: 'requests-review', to: '/requests', title: 'درخواست‌های دارو', desc: 'بررسی، تأیید و آماده‌سازی درخواست‌ها', icon: ClipboardCheck, category: 'supply', roles: MANAGERS, keywords: 'درخواست تایید جعبه' },
  { key: 'purchasing', perm: 'purchasing', to: '/more/purchasing', title: 'سفارش خرید', desc: 'سفارش خرید از تأمین‌کننده و پیشنهاد سفارش', icon: ShoppingCart, category: 'supply', roles: STAFF, keywords: 'خرید تامین‌کننده' },
  { key: 'invoices', perm: 'invoices', to: '/more/invoices', title: 'فاکتورهای خرید', desc: 'فاکتورها، اقلام و تصویر فاکتور', icon: Receipt, category: 'supply', roles: STAFF },
  { key: 'suppliers', perm: 'partners-view', to: '/more/suppliers', title: 'تأمین‌کنندگان', desc: 'شرکت‌های پخش و فروشندگان', icon: Truck, category: 'supply', roles: STAFF },
  { key: 'manufacturers', perm: 'partners-view', to: '/more/manufacturers', title: 'شرکت‌های سازنده', desc: 'برند دارو', icon: Factory, category: 'supply', roles: STAFF },
  { key: 'items', perm: 'items-manage', to: '/more/items', title: 'کاتالوگ داروها', desc: 'فهرست داروها، حداقل موجودی و ورود/خروج اکسل', icon: Pill, category: 'supply', roles: MANAGERS, keywords: 'کاتالوگ دارو اکسل' },
  { key: 'import', perm: 'import', to: '/more/import', title: 'ورود از فایل', desc: 'ورود گروهی کاتالوگ و بچ‌ها از اکسل یا CSV', icon: Upload, category: 'supply', roles: MANAGERS, keywords: 'اکسل csv ایمپورت دسته‌ای کاتالوگ' },

  { key: 'reports', perm: 'reports', to: '/more/reports', title: 'گزارش‌ها', desc: 'گزارش موجودی، گردش، انقضا و خروجی اکسل', icon: BarChart3, category: 'reports', roles: STAFF, keywords: 'اکسل' },
  { key: 'attendance-admin', perm: 'attendance.view', to: '/more/attendance', title: 'حضور و غیاب', desc: 'حاضرین الان، گزارش کارکرد، موارد مشکوک و نقاط QR', icon: UserCheck, category: 'reports', roles: STAFF, keywords: 'حضور غیاب کارکرد شیفت تردد' },
  { key: 'notifications', perm: 'notifications', to: '/more/notifications', title: 'اعلان‌ها', desc: 'کمبود، انقضای نزدیک و درخواست‌ها', icon: Bell, category: 'reports', roles: ALL, keywords: 'هشدار' },
  { key: 'map', perm: 'map-view', to: '/map', title: 'نقشه‌ی عملیات', desc: 'محل ثبت عملیات و موارد خارج از محدوده', icon: MapIcon, category: 'reports', roles: ['admin', 'viewer'] },

  { key: 'users', perm: 'users-manage', to: '/more/users', title: 'کاربران', desc: 'ساخت و ویرایش کاربر، نقش و محل', icon: Users, category: 'admin', roles: ['admin'] },
  { key: 'roles', perm: 'roles-manage', to: '/more/roles', title: 'نقش‌ها', desc: 'نقش‌های سفارشی و مجوزها', icon: UserCog, category: 'admin', roles: ['admin'] },
  { key: 'locations', perm: 'locations-manage', to: '/more/locations', title: 'شعبه‌ها و محل‌ها', desc: 'انبار، شعبه، مزرعه، سالن و اتاق با موقعیت مکانی', icon: MapPin, category: 'admin', roles: ['admin'] },
  { key: 'settings', perm: 'settings-manage', to: '/more/settings', title: 'تنظیمات سامانه', desc: 'انقضا، معدوم‌سازی و موقعیت مکانی', icon: SlidersHorizontal, category: 'admin', roles: ['admin'] },
  { key: 'geofences', perm: 'geofences-manage', to: '/more/geofences', title: 'محدوده‌ها', desc: 'نقطه و شعاع مجاز روی نقشه', icon: Radius, category: 'admin', roles: ['admin'] },
  { key: 'api-keys', perm: 'api-keys-manage', to: '/more/api-keys', title: 'کلیدهای API', desc: 'اتصال به حسابداری و سامانه‌های دیگر', icon: KeyRound, category: 'admin', roles: ['admin'] },
];

/** Effective permissions of a nav user; when the session has not provided a matrix yet, derive it from the role pattern. */
export function permsOf(u: NavUser): string[] {
  return u.permissions ?? effectivePermissions(u.role, null, { canConsume: u.canConsume, canRequest: u.canRequest });
}

/** C12: a page is shown only if the base role allows it and the permission matrix grants the page's permission. */
export function canSee(page: Pick<NavPage, 'roles' | 'needs' | 'perm'>, u: NavUser) {
  if (!page.roles.includes(u.role)) return false;
  const perms = permsOf(u);
  if (page.perm) return perms.includes(page.perm);
  if (page.needs === 'consume') return perms.includes('consume');
  if (page.needs === 'request') return perms.includes('request');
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
  stock: { key: 'stock', to: '/stock', label: 'انبارگردانی', icon: Boxes },
  scan: { key: 'scan', to: '/scan', label: 'اسکن', icon: ScanLine },
  reports: { key: 'reports', to: '/more/reports', label: 'گزارش‌ها', icon: BarChart3 },
  receive: { key: 'receive', to: '/goods-in', label: 'ورود کالا', icon: PackagePlus },
  send: { key: 'send', to: '/send', label: 'ارسال', icon: Send },
  use: { key: 'use', to: '/use', label: 'ثبت مصرف', icon: Syringe },
  request: { key: 'request', to: '/requests', label: 'درخواست', icon: ClipboardList },
} satisfies Record<string, Tab>;

/** Mobile bottom bar: at most five items, chosen by role (and the dynamic-role ticks). */
export function tabsFor(u: NavUser): Tab[] {
  switch (u.role) {
    case 'admin':
      return [HOME, T.stock, T.scan, T.reports, MORE];
    case 'keeper':
      return [HOME, T.receive, T.send, T.scan, MORE];
    case 'viewer':
      return [HOME, T.stock, T.reports, MORE];
    default: {
      const perms = permsOf(u);
      return [HOME, ...(perms.includes('consume') ? [T.use] : []), ...(perms.includes('request') ? [T.request] : []), ...(perms.includes('scan') ? [T.scan] : []), MORE];
    }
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

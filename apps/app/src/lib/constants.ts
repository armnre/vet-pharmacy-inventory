import { daysUntil } from './jalali';

export type Role = 'admin' | 'keeper' | 'branch' | 'viewer';

export const ROLE_NAMES: Record<Role, string> = {
  admin: 'مدیر',
  keeper: 'انباردار',
  branch: 'کاربر شعبه/مزرعه',
  viewer: 'ناظر',
};

export const KIND_NAMES: Record<string, string> = {
  warehouse: 'انبار',
  storage: 'محل نگهداری',
  branch: 'شعبه',
  farm: 'مزرعه',
};

export const NEAR_DAYS = 90;
export const CRITICAL_DAYS = 30;
export const UNCONFIRMED_BOX_DAYS = 7;

export type EffStatus = 'active' | 'near' | 'expired' | 'boxed' | 'transit' | 'used' | 'disposed' | 'recalled' | 'missing';

export const STATUS_NAMES: Record<EffStatus, string> = {
  active: 'فعال',
  near: 'نزدیک انقضا',
  expired: 'منقضی',
  boxed: 'در جعبه',
  transit: 'در راه',
  used: 'مصرف‌شده',
  disposed: 'معدوم‌شده',
  recalled: 'فراخوان‌شده',
  missing: 'مفقود',
};

export const STATUS_TONE: Record<EffStatus, 'ok' | 'warn' | 'bad' | 'muted' | 'info'> = {
  active: 'ok',
  near: 'warn',
  expired: 'bad',
  boxed: 'info',
  transit: 'info',
  used: 'muted',
  disposed: 'muted',
  recalled: 'bad',
  missing: 'bad',
};

export function effStatus(p: { status?: string; expiryDate?: string }): EffStatus {
  if (p.status !== 'active') return (p.status as EffStatus) || 'active';
  const d = daysUntil(p.expiryDate);
  return d < 0 ? 'expired' : d <= NEAR_DAYS ? 'near' : 'active';
}

export const serialOf = (n?: number) => `P-${n ?? '?'}`;
export const boxCodeOf = (n?: number) => `BOX-${n ?? '?'}`;

export const SHIP_STATUS: Record<string, string> = {
  pack: 'در حال بسته‌بندی',
  sent: 'در راه',
  done: 'دریافت‌شده',
  partial: 'دریافت ناقص',
};

export const REQ_STATUS: Record<string, string> = {
  new: 'در انتظار',
  prep: 'آماده‌سازی',
  sent: 'ارسال‌شده',
  done: 'دریافت‌شده',
  rej: 'ردشده',
};

export const DISPOSE_REASONS = ['انقضا', 'آسیب فیزیکی', 'شکست زنجیره سرد', 'فراخوان', 'سایر'];

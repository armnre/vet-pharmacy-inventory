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
  hall: 'سالن',
  room: 'اتاق',
};

/** Defaults for the system settings row (`Settings`, id = "general"); see db/migrations/005. */
export const NEAR_DAYS = 90;
export const CRITICAL_DAYS = 30;
export const UNCONFIRMED_BOX_DAYS = 7;

/** Operation types a geofence rule can apply to (extendable). Only `use` is enforced so far (Phase A). */
export const GEO_OPS = ['use', 'send', 'receive', 'dispose', 'in', 'move'] as const;
export type GeoOp = (typeof GEO_OPS)[number];
export const GEO_OP_NAMES: Record<GeoOp, string> = {
  use: 'مصرف',
  send: 'ارسال',
  receive: 'دریافت',
  dispose: 'معدوم‌سازی',
  in: 'ورود',
  move: 'انتقال',
};

/** Everything the settings screen controls. `SETTINGS_DEFAULTS` mirrors the SQL defaults. */
export type AppSettings = {
  nearDays: number;
  criticalDays: number;
  unconfirmedBoxDays: number;
  disposeNeedsApproval: boolean;
  showStockValue: boolean;
  geoRecord: boolean;
  geoEnforce: boolean;
  geoOps: GeoOp[];
  geoAccuracyM: number;
  geoAllowException: boolean;
  geoAdminExempt: boolean;
  labelWidthMm: number;
  labelHeightMm: number;
  labelColumns: number;
  labelShowManufacturer: boolean;
  /** C2: A4 sheet layout and label typography. */
  labelRows: number;
  labelMarginMm: number;
  labelFontPx: number;
  /** C2: QR square size in mm; 0 = automatic from the label size. */
  labelQrMm: number;
  labelShowItem: boolean;
  labelShowBatch: boolean;
  labelShowExpiry: boolean;
  labelShowManual: boolean;
  videoMaxSec: number;
  videoKeepDays: number;
  /** C5: when true, «ثبت مصرف» is rejected without a video. */
  videoRequired: boolean;
  archiveAfterDays: number;
  /** Section H: attendance system. Off by default so existing installs are unaffected. */
  attendanceEnabled: boolean;
  /** true = reject check-in/check-out outside the site geofence or with bad GPS; false = record and flag only. */
  attendanceEnforceGeofence: boolean;
  attendanceMaxAccuracyM: number;
  /** A second scan within this many seconds is treated as a duplicate of the last event. */
  attendanceMinIntervalSec: number;
  /** An open session older than this is closed automatically by the maintenance job. */
  attendanceAutoCloseHours: number;
  /** true = an unapproved browser device is flagged (reviewable in «موارد مشکوک»). */
  attendanceDeviceBinding: boolean;
  /** Raw coordinates are cleared after this many days (inside/distance are kept). */
  attendanceRetentionDays: number;
  /** Offline scans older than this many hours are rejected; younger ones are stored as late_sync. */
  attendanceLateSyncHours: number;
  /** true = a scan without a photo/video proof is rejected (employer requirement #3). */
  attendanceProofRequired: boolean;
};

export const SETTINGS_DEFAULTS: AppSettings = {
  nearDays: NEAR_DAYS,
  criticalDays: CRITICAL_DAYS,
  unconfirmedBoxDays: UNCONFIRMED_BOX_DAYS,
  disposeNeedsApproval: false,
  showStockValue: false,
  geoRecord: false,
  geoEnforce: false,
  geoOps: ['use'],
  geoAccuracyM: 150,
  geoAllowException: false,
  geoAdminExempt: true,
  labelWidthMm: 50,
  labelHeightMm: 30,
  labelColumns: 4,
  labelShowManufacturer: true,
  labelRows: 8,
  labelMarginMm: 6,
  labelFontPx: 10,
  labelQrMm: 0,
  labelShowItem: true,
  labelShowBatch: true,
  labelShowExpiry: true,
  labelShowManual: true,
  videoMaxSec: 30,
  videoKeepDays: 90,
  videoRequired: false,
  archiveAfterDays: 365,
  attendanceEnabled: false,
  attendanceEnforceGeofence: true,
  attendanceMaxAccuracyM: 100,
  attendanceMinIntervalSec: 60,
  attendanceAutoCloseHours: 14,
  attendanceDeviceBinding: true,
  attendanceRetentionDays: 365,
  attendanceLateSyncHours: 24,
  attendanceProofRequired: false,
};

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

/**
 * Effective status of a package. `st` carries the configured near-expiry threshold
 * (settings screen); without it the default NEAR_DAYS applies.
 */
export function effStatus(p: { status?: string; expiryDate?: string }, st?: { nearDays?: number }): EffStatus {
  if (p.status !== 'active') return (p.status as EffStatus) || 'active';
  const d = daysUntil(p.expiryDate);
  const near = st?.nearDays ?? NEAR_DAYS;
  return d < 0 ? 'expired' : d <= near ? 'near' : 'active';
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
  new: 'در انتظار بررسی',
  ok: 'تاییدشده',
  prep: 'در حال آماده‌سازی',
  sent: 'ارسال‌شده',
  done: 'دریافت‌شده',
  rej: 'ردشده',
  cancel: 'لغو توسط درخواست‌کننده',
};

export const DISPOSE_REASONS = ['انقضا', 'آسیب فیزیکی', 'شکست زنجیره سرد', 'فراخوان', 'سایر'];

/** Audit-log operation types, shown on the map legend and in reports. */
export const OP_NAMES: Record<string, string> = {
  in: 'ورود',
  use: 'مصرف',
  send: 'ارسال',
  receive: 'دریافت',
  move: 'انتقال',
  dispose: 'معدوم‌سازی',
  count: 'انبارگردانی',
  recall: 'فراخوان',
  missing: 'مفقودی',
  request: 'درخواست',
  box: 'جعبه',
  admin: 'مدیریت',
  login_otp_demo: 'ورود با کد دمو',
  login_password: 'ورود با رمز',
  purchase: 'خرید',
  attendance: 'حضور و غیاب',
};

/** One colour per operation type on the operations map. */
export const OP_COLORS: Record<string, string> = {
  in: '#0d9488',
  use: '#e11d48',
  send: '#2563eb',
  receive: '#16a34a',
  move: '#d97706',
  dispose: '#7c3aed',
  count: '#64748b',
  recall: '#dc2626',
  missing: '#0f172a',
  request: '#0891b2',
  box: '#4f46e5',
  admin: '#6b7280',
  attendance: '#0d9488',
};

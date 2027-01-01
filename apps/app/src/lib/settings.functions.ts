import { z } from 'zod';
import { publicFn, ZiteError } from 'zitejs/start';
import { requireStaff } from './auth.server';
import { logEvent } from './inventory.server';
import { getSettings, saveSettings } from './settings.server';
import { GEO_OPS, GEO_OP_NAMES, type AppSettings, type GeoOp } from './constants';

const tok = z.object({ token: z.string() });

const settingsShape = z.object({
  nearDays: z.number().int().min(1).max(730),
  criticalDays: z.number().int().min(0).max(730),
  unconfirmedBoxDays: z.number().int().min(1).max(365),
  disposeNeedsApproval: z.boolean(),
  showStockValue: z.boolean(),
  geoRecord: z.boolean(),
  geoEnforce: z.boolean(),
  geoOps: z.array(z.enum(GEO_OPS)),
  geoAccuracyM: z.number().min(10).max(10_000),
  geoAllowException: z.boolean(),
  geoAdminExempt: z.boolean(),
  labelWidthMm: z.number().min(20).max(210),
  labelHeightMm: z.number().min(15).max(297),
  labelColumns: z.number().int().min(1).max(8),
  labelShowManufacturer: z.boolean(),
  labelRows: z.number().int().min(1).max(20),
  labelMarginMm: z.number().min(0).max(25),
  labelFontPx: z.number().int().min(6).max(16),
  labelQrMm: z.number().min(0).max(80),
  labelShowItem: z.boolean(),
  labelShowBatch: z.boolean(),
  labelShowExpiry: z.boolean(),
  labelShowManual: z.boolean(),
  videoMaxSec: z.number().int().min(5).max(60),
  videoKeepDays: z.number().int().min(7).max(3650),
  videoRequired: z.boolean(),
  archiveAfterDays: z.number().int().min(30).max(3650),
  attendanceEnabled: z.boolean(),
  attendanceEnforceGeofence: z.boolean(),
  attendanceMaxAccuracyM: z.number().min(10).max(1000),
  attendanceMinIntervalSec: z.number().int().min(10).max(3600),
  attendanceAutoCloseHours: z.number().min(1).max(48),
  attendanceDeviceBinding: z.boolean(),
  attendanceRetentionDays: z.number().int().min(30).max(3650),
  attendanceLateSyncHours: z.number().int().min(1).max(168),
  attendanceProofRequired: z.boolean(),
});

/** Reads the system settings — every signed-in user needs them (thresholds shape everyone's view). */
export const getSystemSettings = publicFn({ method: 'GET', description: 'Reads the system settings row' })
  .validator(tok)
  .handler(async ({ data }) => {
    await requireStaff(data.token);
    return getSettings();
  });

/** Saves the system settings — administrators only; every change is written to the audit log. */
export const saveSystemSettings = publicFn({ method: 'POST', description: 'Saves the system settings (admin only)' })
  .validator(tok.extend({ settings: settingsShape }))
  .handler(async ({ data }) => {
    const { staff } = await requireStaff(data.token, { perm: 'settings-manage', roles: ['admin'] });
    const s = data.settings;
    if (s.criticalDays > s.nearDays) throw new ZiteError('BAD_REQUEST', 'آستانهٔ بحران نباید بزرگ‌تر از آستانهٔ نزدیک انقضا باشد');
    if ((s.geoEnforce || s.geoRecord) && !s.geoOps.length) throw new ZiteError('BAD_REQUEST', 'حداقل یک نوع عملیات مشمول موقعیت مکانی را انتخاب کنید');
    const next: AppSettings = { ...s, geoOps: s.geoOps as GeoOp[] };
    const before = await getSettings();
    await saveSettings(next);
    const flags: string[] = [];
    if (before.nearDays !== next.nearDays || before.criticalDays !== next.criticalDays) flags.push(`آستانهٔ انقضا ${next.criticalDays}/${next.nearDays} روز`);
    if (before.unconfirmedBoxDays !== next.unconfirmedBoxDays) flags.push(`جعبهٔ تاییدنشده ${next.unconfirmedBoxDays} روز`);
    if (before.disposeNeedsApproval !== next.disposeNeedsApproval) flags.push(`تایید مدیر برای معدوم‌سازی ${next.disposeNeedsApproval ? 'روشن' : 'خاموش'}`);
    if (before.showStockValue !== next.showStockValue) flags.push(`نمایش ارزش موجودی ${next.showStockValue ? 'روشن' : 'خاموش'}`);
    if (before.geoRecord !== next.geoRecord) flags.push(`ثبت موقعیت مکانی ${next.geoRecord ? 'روشن' : 'خاموش'}`);
    if (before.geoEnforce !== next.geoEnforce) flags.push(`الزام داخل محدوده ${next.geoEnforce ? 'روشن' : 'خاموش'}`);
    if (before.geoAccuracyM !== next.geoAccuracyM) flags.push(`آستانهٔ دقت ${next.geoAccuracyM} متر`);
    if (before.geoAllowException !== next.geoAllowException) flags.push(`ثبت استثنا ${next.geoAllowException ? 'روشن' : 'خاموش'}`);
    if (before.geoAdminExempt !== next.geoAdminExempt) flags.push(`معافیت مدیر ${next.geoAdminExempt ? 'روشن' : 'خاموش'}`);
    if (before.labelWidthMm !== next.labelWidthMm || before.labelHeightMm !== next.labelHeightMm || before.labelColumns !== next.labelColumns || before.labelRows !== next.labelRows || before.labelMarginMm !== next.labelMarginMm) flags.push(`برچسب ${next.labelWidthMm}×${next.labelHeightMm} میلی‌متر · A4 ${next.labelColumns}×${next.labelRows} با حاشیه ${next.labelMarginMm}`);
    if (before.labelFontPx !== next.labelFontPx) flags.push(`اندازهٔ قلم برچسب ${next.labelFontPx} پیکسل`);
    if (before.labelQrMm !== next.labelQrMm) flags.push(`اندازهٔ QR برچسب ${next.labelQrMm > 0 ? `${next.labelQrMm} میلی‌متر` : 'خودکار'}`);
    if (before.labelShowItem !== next.labelShowItem || before.labelShowManufacturer !== next.labelShowManufacturer || before.labelShowBatch !== next.labelShowBatch || before.labelShowExpiry !== next.labelShowExpiry || before.labelShowManual !== next.labelShowManual) flags.push(`فیلدهای برچسب تغییر کرد`);
    if (before.videoMaxSec !== next.videoMaxSec || before.videoKeepDays !== next.videoKeepDays) flags.push(`فیلم مصرف حداکثر ${next.videoMaxSec} ثانیه، نگهداری ${next.videoKeepDays} روز`);
    if (before.videoRequired !== next.videoRequired) flags.push(`فیلم مصرف ${next.videoRequired ? 'اجباری' : 'اختیاری'}`);
    if (before.archiveAfterDays !== next.archiveAfterDays) flags.push(`آرشیو پس از ${next.archiveAfterDays} روز`);
    if (before.attendanceEnabled !== next.attendanceEnabled) flags.push(`سامانهٔ حضور و غیاب ${next.attendanceEnabled ? 'روشن' : 'خاموش'}`);
    if (before.attendanceEnforceGeofence !== next.attendanceEnforceGeofence) flags.push(`الزام محدوده در حضور ${next.attendanceEnforceGeofence ? 'روشن' : 'خاموش'}`);
    if (before.attendanceMaxAccuracyM !== next.attendanceMaxAccuracyM) flags.push(`حداکثر خطای موقعیت حضور ${next.attendanceMaxAccuracyM} متر`);
    if (before.attendanceMinIntervalSec !== next.attendanceMinIntervalSec) flags.push(`فاصلهٔ حداقل بین دو اسکن حضور ${next.attendanceMinIntervalSec} ثانیه`);
    if (before.attendanceAutoCloseHours !== next.attendanceAutoCloseHours) flags.push(`بستن خودکار حضور پس از ${next.attendanceAutoCloseHours} ساعت`);
    if (before.attendanceDeviceBinding !== next.attendanceDeviceBinding) flags.push(`کنترل دستگاه حضور ${next.attendanceDeviceBinding ? 'روشن' : 'خاموش'}`);
    if (before.attendanceRetentionDays !== next.attendanceRetentionDays) flags.push(`نگهداری مختصات حضور ${next.attendanceRetentionDays} روز`);
    if (before.attendanceLateSyncHours !== next.attendanceLateSyncHours) flags.push(`همگام‌سازی آفلاین حضور تا ${next.attendanceLateSyncHours} ساعت`);
    if (before.attendanceProofRequired !== next.attendanceProofRequired) flags.push(`ارسال عکس یا فیلم حضور ${next.attendanceProofRequired ? 'اجباری' : 'اختیاری'}`);
    if (before.geoOps.join(',') !== next.geoOps.join(',')) flags.push(`عملیات مشمول: ${next.geoOps.map(o => GEO_OP_NAMES[o]).join('، ') || '—'}`);
    await logEvent(staff, { type: 'admin', summary: `به‌روزرسانی تنظیمات سیستم${flags.length ? ` — ${flags.join(' · ')}` : ''}` });
    return { ok: true, settings: next };
  });

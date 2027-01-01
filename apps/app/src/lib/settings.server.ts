import { zite } from 'zitejs/db';
import { SETTINGS_DEFAULTS, type AppSettings, type GeoOp, GEO_OPS } from './constants';

const TTL_MS = 5000;
let cache: { at: number; value: AppSettings } | undefined;

const num = (v: unknown, d: number) => (typeof v === 'number' && Number.isFinite(v) ? v : d);

function parseOps(v: unknown): GeoOp[] {
  try {
    const arr = JSON.parse(String(v ?? ''));
    if (!Array.isArray(arr)) return [...SETTINGS_DEFAULTS.geoOps];
    const out = arr.filter((x): x is GeoOp => (GEO_OPS as readonly string[]).includes(String(x)));
    return out.length ? out : [...SETTINGS_DEFAULTS.geoOps];
  } catch {
    return [...SETTINGS_DEFAULTS.geoOps];
  }
}

function fromRow(row: { [k: string]: unknown }): AppSettings {
  return {
    nearDays: num(row.nearDays, SETTINGS_DEFAULTS.nearDays),
    criticalDays: num(row.criticalDays, SETTINGS_DEFAULTS.criticalDays),
    unconfirmedBoxDays: num(row.unconfirmedBoxDays, SETTINGS_DEFAULTS.unconfirmedBoxDays),
    disposeNeedsApproval: row.disposeNeedsApproval === true,
    showStockValue: row.showStockValue === true,
    geoRecord: row.geoRecord === true,
    geoEnforce: row.geoEnforce === true,
    geoOps: parseOps(row.geoOps),
    geoAccuracyM: num(row.geoAccuracyM, SETTINGS_DEFAULTS.geoAccuracyM),
    geoAllowException: row.geoAllowException === true,
    geoAdminExempt: row.geoAdminExempt === true,
    labelWidthMm: num(row.labelWidthMm, SETTINGS_DEFAULTS.labelWidthMm),
    labelHeightMm: num(row.labelHeightMm, SETTINGS_DEFAULTS.labelHeightMm),
    labelColumns: num(row.labelColumns, SETTINGS_DEFAULTS.labelColumns),
    labelShowManufacturer: row.labelShowManufacturer !== false,
    labelRows: num(row.labelRows, SETTINGS_DEFAULTS.labelRows),
    labelMarginMm: num(row.labelMarginMm, SETTINGS_DEFAULTS.labelMarginMm),
    labelFontPx: num(row.labelFontPx, SETTINGS_DEFAULTS.labelFontPx),
    labelQrMm: num(row.labelQrMm, SETTINGS_DEFAULTS.labelQrMm),
    labelShowItem: row.labelShowItem !== false,
    labelShowBatch: row.labelShowBatch !== false,
    labelShowExpiry: row.labelShowExpiry !== false,
    labelShowManual: row.labelShowManual !== false,
    videoMaxSec: num(row.videoMaxSec, SETTINGS_DEFAULTS.videoMaxSec),
    videoKeepDays: num(row.videoKeepDays, SETTINGS_DEFAULTS.videoKeepDays),
    videoRequired: row.videoRequired === true,
    archiveAfterDays: num(row.archiveAfterDays, SETTINGS_DEFAULTS.archiveAfterDays),
    attendanceEnabled: row.attendanceEnabled === true,
    attendanceEnforceGeofence: row.attendanceEnforceGeofence !== false,
    attendanceMaxAccuracyM: num(row.attendanceMaxAccuracyM, SETTINGS_DEFAULTS.attendanceMaxAccuracyM),
    attendanceMinIntervalSec: num(row.attendanceMinIntervalSec, SETTINGS_DEFAULTS.attendanceMinIntervalSec),
    attendanceAutoCloseHours: num(row.attendanceAutoCloseHours, SETTINGS_DEFAULTS.attendanceAutoCloseHours),
    attendanceDeviceBinding: row.attendanceDeviceBinding !== false,
    attendanceRetentionDays: num(row.attendanceRetentionDays, SETTINGS_DEFAULTS.attendanceRetentionDays),
    attendanceLateSyncHours: num(row.attendanceLateSyncHours, SETTINGS_DEFAULTS.attendanceLateSyncHours),
    attendanceProofRequired: row.attendanceProofRequired === true,
  };
}

/** Reads the single settings row (5 s cache so a request never hammers the table). */
export async function getSettings(): Promise<AppSettings> {
  if (cache && Date.now() - cache.at < TTL_MS) return cache.value;
  const row = await zite.settings.findOne({ filters: { key: 'general' } }).catch(() => undefined);
  const value = row ? fromRow(row as unknown as Record<string, unknown>) : { ...SETTINGS_DEFAULTS };
  cache = { at: Date.now(), value };
  return value;
}

export function invalidateSettings() {
  cache = undefined;
}

/** Persists a full settings object (admin-only at the function layer) and drops the cache. */
export async function saveSettings(s: AppSettings) {
  const record = {
    nearDays: s.nearDays,
    criticalDays: s.criticalDays,
    unconfirmedBoxDays: s.unconfirmedBoxDays,
    disposeNeedsApproval: s.disposeNeedsApproval,
    showStockValue: s.showStockValue,
    geoRecord: s.geoRecord,
    geoEnforce: s.geoEnforce,
    geoOps: JSON.stringify(s.geoOps),
    geoAccuracyM: s.geoAccuracyM,
    geoAllowException: s.geoAllowException,
    geoAdminExempt: s.geoAdminExempt,
    labelWidthMm: s.labelWidthMm,
    labelHeightMm: s.labelHeightMm,
    labelColumns: s.labelColumns,
    labelShowManufacturer: s.labelShowManufacturer,
    labelRows: s.labelRows,
    labelMarginMm: s.labelMarginMm,
    labelFontPx: s.labelFontPx,
    labelQrMm: s.labelQrMm,
    labelShowItem: s.labelShowItem,
    labelShowBatch: s.labelShowBatch,
    labelShowExpiry: s.labelShowExpiry,
    labelShowManual: s.labelShowManual,
    videoMaxSec: s.videoMaxSec,
    videoKeepDays: s.videoKeepDays,
    videoRequired: s.videoRequired,
    archiveAfterDays: s.archiveAfterDays,
    attendanceEnabled: s.attendanceEnabled,
    attendanceEnforceGeofence: s.attendanceEnforceGeofence,
    attendanceMaxAccuracyM: s.attendanceMaxAccuracyM,
    attendanceMinIntervalSec: s.attendanceMinIntervalSec,
    attendanceAutoCloseHours: s.attendanceAutoCloseHours,
    attendanceDeviceBinding: s.attendanceDeviceBinding,
    attendanceRetentionDays: s.attendanceRetentionDays,
    attendanceLateSyncHours: s.attendanceLateSyncHours,
    attendanceProofRequired: s.attendanceProofRequired,
    updatedAt: new Date().toISOString(),
  };
  await zite.settings.bulkCreate({ records: [{ key: 'general', ...record }], matchOn: ['key'] });
  invalidateSettings();
  return s;
}

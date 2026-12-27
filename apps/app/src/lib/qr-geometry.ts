import QRCode from 'qrcode';

/** A4 — printed QR geometry: every module (including the 4-module quiet zone on each side) needs ≥ 0.4 mm. */
export const QR_MIN_MODULE_MM = 0.4;
export const QR_QUIET_MODULES = 4;
export type QrLevel = 'L' | 'M' | 'Q' | 'H';

export function qrModules(text: string, level: QrLevel = 'M'): number {
  return QRCode.create(text, { errorCorrectionLevel: level }).modules.size;
}

/** Smallest printed QR side (mm) that keeps each module at least 0.4 mm. */
export function qrMinSizeMm(text: string, level: QrLevel = 'M'): number {
  const mm = (qrModules(text, level) + QR_QUIET_MODULES * 2) * QR_MIN_MODULE_MM;
  return Math.ceil(mm * 10) / 10;
}

/** Bigger labels use the sturdier Q level; small ones stay at M so the symbol does not grow. */
export function qrLevelFor(qrMm: number): QrLevel {
  return qrMm >= 24 ? 'Q' : 'M';
}

export type LabelTemplate = 'a4' | 'roll';
/** A4 sheet printable width (210 mm) minus its 6 mm side margins. */
export const A4_PRINT_WIDTH_MM = 198;
export const A4_GAP_MM = 3;

/** Printed side of the QR square in mm: exact for the roll template, bounded by the A4 column width. */
export function qrSideMm(tpl: LabelTemplate, w: number, h: number, columns = 4): number {
  const raw = tpl === 'roll' ? Math.min(h - 4, w * 0.42) : Math.min(26, (A4_PRINT_WIDTH_MM - (columns - 1) * A4_GAP_MM) / columns - 4);
  return Math.max(1, Math.round(raw * 10) / 10);
}

/** Longest code a label can carry (a signed batch code) — used for the size warnings. */
export const SAMPLE_BATCH_QR = 'B-01234567-89ab-cdef-0123-456789abcdef.K7QX2M4A';
export const SAMPLE_PACKAGE_QR = 'PK-ABCDEFGHJKLMNPQR';

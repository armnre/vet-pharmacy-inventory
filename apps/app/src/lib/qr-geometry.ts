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
/** A4 sheet geometry (mm). */
export const A4_SHEET_W_MM = 210;
export const A4_SHEET_H_MM = 297;
export const A4_MARGIN_MM = 6;
export const A4_ROWS = 8;
/** A4 printable width (210 mm) minus its default 6 mm side margins. */
export const A4_PRINT_WIDTH_MM = A4_SHEET_W_MM - 2 * A4_MARGIN_MM;
export const A4_GAP_MM = 3;
export type LabelLayoutOptions = { rows?: number; marginMm?: number; qrMm?: number };
export type LabelGeometry = { side: number; colW: number; rowH: number; maxSide: number };

/** Printed geometry of one label: QR side plus the A4 cell used by the grid. The qrMm option overrides the QR size (0 = automatic). */
export function labelGeometry(tpl: LabelTemplate, w: number, h: number, columns = 4, opts: LabelLayoutOptions = {}): LabelGeometry {
  const rows = Math.max(1, Math.min(20, opts.rows ?? A4_ROWS));
  const margin = Math.max(0, Math.min(25, opts.marginMm ?? A4_MARGIN_MM));
  const round = (v: number) => Math.max(1, Math.round(Math.max(1, v) * 10) / 10);
  if (tpl === 'roll') {
    const maxSide = Math.max(1, Math.min(h - 4, w - 4));
    const auto = Math.min(h - 4, w * 0.42);
    const raw = opts.qrMm && opts.qrMm > 0 ? Math.min(opts.qrMm, maxSide) : auto;
    return { side: round(raw), colW: round(w), rowH: round(h), maxSide: round(maxSide) };
  }
  const colW = (A4_SHEET_W_MM - 2 * margin - (columns - 1) * A4_GAP_MM) / columns;
  const rowH = (A4_SHEET_H_MM - 2 * margin - (rows - 1) * A4_GAP_MM) / rows;
  const maxSide = Math.min(colW - 4, rowH - 4);
  const auto = Math.min(26, maxSide);
  const raw = opts.qrMm && opts.qrMm > 0 ? Math.min(opts.qrMm, maxSide) : auto;
  return { side: round(raw), colW: round(colW), rowH: round(rowH), maxSide: round(maxSide) };
}

/** Printed side of the QR square in mm: exact for the roll template, bounded by the A4 cell. */
export function qrSideMm(tpl: LabelTemplate, w: number, h: number, columns = 4, opts: LabelLayoutOptions = {}): number {
  return labelGeometry(tpl, w, h, columns, opts).side;
}

/** Longest code a label can carry (a signed batch code) — used for the size warnings. */
export const SAMPLE_BATCH_QR = 'B-01234567-89ab-cdef-0123-456789abcdef.K7QX2M4A';
export const SAMPLE_PACKAGE_QR = 'PK-ABCDEFGHJKLMNPQR';

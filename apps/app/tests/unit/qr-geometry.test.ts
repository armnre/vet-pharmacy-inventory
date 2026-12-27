import { describe, expect, it } from 'vitest';
import {
  A4_GAP_MM,
  A4_PRINT_WIDTH_MM,
  QR_MIN_MODULE_MM,
  QR_QUIET_MODULES,
  SAMPLE_BATCH_QR,
  SAMPLE_PACKAGE_QR,
  labelGeometry,
  qrLevelFor,
  qrMinSizeMm,
  qrModules,
  qrSideMm,
} from '../../src/lib/qr-geometry';

describe('A4 — printed QR geometry', () => {
  it('min size = (modules + 8 quiet modules) × 0.4 mm', () => {
    for (const code of [SAMPLE_PACKAGE_QR, SAMPLE_BATCH_QR]) {
      const expected = Math.ceil((qrModules(code) + QR_QUIET_MODULES * 2) * QR_MIN_MODULE_MM * 10) / 10;
      expect(qrMinSizeMm(code)).toBe(expected);
    }
    expect(QR_QUIET_MODULES * 2).toBe(8);
  });

  it('bigger labels get the sturdier Q level, smaller ones stay at M', () => {
    expect(qrLevelFor(20)).toBe('M');
    expect(qrLevelFor(23.9)).toBe('M');
    expect(qrLevelFor(24)).toBe('Q');
    // Q needs more modules than M, so the minimum size grows accordingly.
    expect(qrModules(SAMPLE_BATCH_QR, 'Q')).toBeGreaterThanOrEqual(qrModules(SAMPLE_BATCH_QR, 'M'));
  });

  it('roll labels (50×30 and 70×40) are big enough for every label code — no warning', () => {
    expect(qrSideMm('roll', 50, 30)).toBe(21);
    expect(qrSideMm('roll', 70, 40)).toBe(29.4);
    for (const [w, h] of [[50, 30], [70, 40]]) {
      const side = qrSideMm('roll', w, h);
      for (const code of [SAMPLE_PACKAGE_QR, SAMPLE_BATCH_QR]) {
        expect(side).toBeGreaterThanOrEqual(qrMinSizeMm(code, qrLevelFor(side)));
      }
    }
  });

  it('a too-small roll label is flagged (the long batch code does not fit)', () => {
    const side = qrSideMm('roll', 30, 20);
    expect(side).toBe(12.6);
    expect(side).toBeLessThan(qrMinSizeMm(SAMPLE_BATCH_QR, qrLevelFor(side)));
    // the shorter package code still fits at this size
    expect(side).toBeGreaterThanOrEqual(qrMinSizeMm(SAMPLE_PACKAGE_QR, qrLevelFor(side)));
  });

  it('A4 labels fit inside the printable width and shrink when the columns get too many', () => {
    for (const columns of [2, 3, 4, 5]) {
      const side = qrSideMm('a4', 50, 30, columns);
      const cell = (A4_PRINT_WIDTH_MM - (columns - 1) * A4_GAP_MM) / columns;
      expect(side).toBeLessThanOrEqual(cell);
      expect(side).toBeGreaterThan(0);
    }
    expect(qrSideMm('a4', 50, 30, 4)).toBe(26);
    expect(qrSideMm('a4', 50, 30, 8)).toBeLessThan(qrSideMm('a4', 50, 30, 4));
    // A4's 26 mm side is enough for the long signed batch code at Q
    const side = qrSideMm('a4', 50, 30, 4);
    expect(side).toBeGreaterThanOrEqual(qrMinSizeMm(SAMPLE_BATCH_QR, qrLevelFor(side)));
  });

  it('a 50×30 roll label keeps ≥ 0.4 mm modules for the long signed batch code at level M', () => {
    const side = qrSideMm('roll', 50, 30);
    expect((qrModules(SAMPLE_BATCH_QR, 'M') + QR_QUIET_MODULES * 2) * QR_MIN_MODULE_MM).toBeLessThanOrEqual(side);
  });
});

describe('C2 — configurable label layout (rows, margin, QR size override)', () => {
  it('default geometry matches the built-in A4 values: 4×8 with 6 mm margin, 26 mm QR', () => {
    const g = labelGeometry('a4', 50, 30, 4);
    expect(g).toEqual(labelGeometry('a4', 50, 30, 4, { rows: 8, marginMm: 6, qrMm: 0 }));
    expect(g.side).toBe(26);
    // colW = (210 − 2×6 − 3×3) / 4 = 47.25 ; rowH = (297 − 2×6 − 7×3) / 8 = 33
    expect(g.colW).toBe(47.3);
    expect(g.rowH).toBe(33);
    expect(g.maxSide).toBe(29);
    expect(labelGeometry('roll', 50, 30)).toMatchObject({ side: 21, colW: 50, rowH: 30, maxSide: 26 });
  });

  it('more rows or a larger margin shrink the A4 cell; the QR never exceeds the cell', () => {
    const base = labelGeometry('a4', 50, 30, 4, { rows: 8, marginMm: 6 });
    const dense = labelGeometry('a4', 50, 30, 4, { rows: 14, marginMm: 6 });
    const wide = labelGeometry('a4', 50, 30, 4, { rows: 8, marginMm: 20 });
    expect(dense.rowH).toBeLessThan(base.rowH);
    expect(wide.colW).toBeLessThan(base.colW);
    expect(wide.rowH).toBeLessThan(base.rowH);
    // rowH = (297 − 2×20 − 7×3) / 8 = 29.5 ⇒ maxSide = min(colW − 4, 25.5) = 25.5
    expect(wide.rowH).toBe(29.5);
    expect(wide.maxSide).toBe(Math.round((wide.rowH - 4) * 10) / 10);
    expect(dense.side).toBeLessThanOrEqual(dense.maxSide);
    // extreme rows still clamp to rows 1..20 and margin 0..25
    expect(labelGeometry('a4', 50, 30, 4, { rows: 0 }).rowH).toBe(labelGeometry('a4', 50, 30, 4, { rows: 1 }).rowH);
    expect(labelGeometry('a4', 50, 30, 4, { rows: 99 }).rowH).toBe(labelGeometry('a4', 50, 30, 4, { rows: 20 }).rowH);
    expect(labelGeometry('a4', 50, 30, 4, { marginMm: 99 }).colW).toBe(labelGeometry('a4', 50, 30, 4, { marginMm: 25 }).colW);
  });

  it('qrMm sets the QR square on both templates and is clamped to the available space', () => {
    expect(labelGeometry('roll', 50, 30, 4, { qrMm: 16 }).side).toBe(16);
    expect(labelGeometry('roll', 50, 30, 4, { qrMm: 25 }).side).toBe(25);
    // max roll side = min(h−4, w−4) = 26
    expect(labelGeometry('roll', 50, 30, 4, { qrMm: 40 })).toMatchObject({ side: 26, maxSide: 26 });
    expect(labelGeometry('a4', 50, 30, 4, { rows: 8, marginMm: 6, qrMm: 18 }).side).toBe(18);
    // A4 cell with 8 rows / 6 mm margin allows at most 29 mm
    expect(labelGeometry('a4', 50, 30, 4, { rows: 8, marginMm: 6, qrMm: 50 }).side).toBe(29);
    // 0 means automatic, same as omitting it
    expect(labelGeometry('a4', 50, 30, 4, { qrMm: 0 }).side).toBe(26);
  });

  it('a chosen QR size still warns when it is below the scannable minimum', () => {
    const side = labelGeometry('roll', 50, 30, 4, { qrMm: 12 }).side;
    expect(side).toBe(12);
    expect(side).toBeLessThan(qrMinSizeMm(SAMPLE_BATCH_QR, qrLevelFor(side)));
  });
});

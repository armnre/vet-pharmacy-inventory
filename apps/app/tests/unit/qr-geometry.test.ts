import { describe, expect, it } from 'vitest';
import {
  A4_GAP_MM,
  A4_PRINT_WIDTH_MM,
  QR_MIN_MODULE_MM,
  QR_QUIET_MODULES,
  SAMPLE_BATCH_QR,
  SAMPLE_PACKAGE_QR,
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

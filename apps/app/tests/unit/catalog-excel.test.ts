import { describe, expect, it } from 'vitest';
import {
  CATALOG_COLUMNS,
  CATALOG_EXPORT_COLUMNS,
  CATALOG_SAMPLE,
  catalogExportRows,
  catalogIssues,
  intOf,
  parseCatalogSheet,
  picker,
  CATALOG_HEADS,
} from '../../src/lib/catalog-excel';

const sheetFromSample = () => {
  const heads = CATALOG_COLUMNS;
  return CATALOG_SAMPLE.map(r => Object.fromEntries(heads.map((h, i) => [h, r[i] ?? ''])));
};

describe('catalog excel helpers', () => {
  it('template and export columns share the same first eight columns', () => {
    expect(CATALOG_EXPORT_COLUMNS.slice(0, CATALOG_COLUMNS.length)).toEqual(CATALOG_COLUMNS);
    expect(CATALOG_SAMPLE[0]).toHaveLength(CATALOG_COLUMNS.length);
  });

  it('parses the sample template sheet into one catalog row', () => {
    const { rows, missing } = parseCatalogSheet(sheetFromSample());
    expect(missing).toEqual([]);
    expect(rows).toEqual([
      {
        name: 'داروی نمونه',
        manufacturer: 'شرکت سازنده نمونه',
        supplier: 'تامین‌کننده نمونه',
        category: 'دسته نمونه',
        unit: 'ویال',
        minStock: 5,
        withdrawalDays: 14,
        storage: 'یخچال ۲ تا ۸',
      },
    ]);
  });

  it('matches header aliases across Arabic/Persian letters and half-spaces', () => {
    const p = picker({ 'نام كالا': 'دارو', 'دوره منع مصرف': '۷', 'شرکت سازنده': 'سازنده' }, CATALOG_HEADS);
    const { rows, missing } = parseCatalogSheet([{ 'نام كالا': 'داروی الف', 'دوره منع مصرف': '۷', 'شركت سازنده': 'سازمان الف' }]);
    expect(missing).toEqual([]);
    expect(rows[0]).toMatchObject({ name: 'داروی الف', manufacturer: 'سازمان الف', withdrawalDays: 7 });
    expect(p.has('name')).toBe(true);
    expect(p.get('withdrawalDays')).toBe('۷');
  });

  it('reports a missing name column and an empty sheet without crashing', () => {
    expect(parseCatalogSheet([])).toEqual({ rows: [], missing: [] });
    expect(parseCatalogSheet([{ 'شرکت سازنده': 'سازنده' }])).toEqual({ rows: [], missing: ['نام دارو'] });
  });

  it('reads Persian digits and stray characters in numeric cells', () => {
    expect(intOf('۱۴')).toBe(14);
    expect(intOf(' 5 ')).toBe(5);
    expect(intOf('')).toBe(0);
    expect(intOf(undefined)).toBe(0);
  });

  it('flags rows whose drug name is empty or too short, with the spreadsheet line number', () => {
    const { rows } = parseCatalogSheet([
      { 'نام دارو': 'ا' },
      { 'نام دارو': 'داروی ب' },
      { 'نام دارو': '  ' },
    ]);
    expect(catalogIssues(rows)).toEqual([
      'ردیف 2: نام دارو خالی یا کوتاه است',
      'ردیف 4: نام دارو خالی یا کوتاه است',
    ]);
  });

  it('exports catalog rows in template order with a Persian status column', () => {
    const out = catalogExportRows(
      [
        { name: 'دارو۱', category: 'آنتی‌بیوتیک', unit: 'ویال', minStock: 3, withdrawalDays: 10, storage: 'یخچال', manufacturerId: 'm1', supplierId: 's1', active: true },
        { name: 'دارو۲', category: '', unit: '', minStock: 0, withdrawalDays: 0, storage: '', manufacturerId: '', supplierId: '', active: false },
      ],
      id => (id === 'm1' ? 'سازنده۱' : ''),
      id => (id === 's1' ? 'تامین۱' : ''),
    );
    expect(out[0]).toEqual(['دارو۱', 'سازنده۱', 'تامین۱', 'آنتی‌بیوتیک', 'ویال', 3, 10, 'یخچال', 'فعال']);
    expect(out[1]).toEqual(['دارو۲', '', '', '', '', 0, 0, '', 'غیرفعال']);
    // exported rows round-trip through the parser
    const sheet = out.map(r => Object.fromEntries(CATALOG_EXPORT_COLUMNS.map((h, i) => [h, r[i]])));
    expect(parseCatalogSheet(sheet).rows[0]).toMatchObject({ name: 'دارو۱', minStock: 3, withdrawalDays: 10, storage: 'یخچال' });
  });
});

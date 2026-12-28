import { normDigits } from './jalali';

export type CatalogRow = { name: string; manufacturer: string; supplier: string; category: string; unit: string; minStock: number; withdrawalDays: number; storage: string };

/** Standard spreadsheet columns (the same headers the importer recognizes). */
export const CATALOG_COLUMNS = ['نام دارو', 'شرکت سازنده', 'تامین‌کننده', 'دسته', 'واحد', 'حداقل موجودی', 'منع مصرف (روز)', 'شرایط نگهداری'];
export const CATALOG_EXPORT_COLUMNS = [...CATALOG_COLUMNS, 'وضعیت'];
export const CATALOG_TEMPLATE_FILE = 'قالب-کاتالوگ-داروها';
export const CATALOG_SAMPLE: string[][] = [['داروی نمونه', 'شرکت سازنده نمونه', 'تامین‌کننده نمونه', 'دسته نمونه', 'ویال', '5', '14', 'یخچال ۲ تا ۸']];

export const CATALOG_HEADS: Record<string, string[]> = {
  name: ['نام دارو', 'نام کالا', 'نام', 'دارو', 'name', 'item'],
  manufacturer: ['شرکت سازنده', 'شرکت', 'سازنده', 'برند', 'manufacturer', 'maker'],
  supplier: ['تامین کننده', 'تامین‌کننده', 'فروشنده', 'supplier', 'vendor'],
  category: ['دسته', 'دسته بندی', 'دسته‌بندی', 'گروه', 'category'],
  unit: ['واحد', 'شکل', 'واحد/شکل', 'unit', 'form'],
  minStock: ['حداقل موجودی', 'حداقل', 'minstock', 'min stock'],
  withdrawalDays: ['منع مصرف', 'دوره منع مصرف', 'منع مصرف (روز)', 'withdrawal', 'withdrawal days'],
  storage: ['شرایط نگهداری', 'نگهداری', 'storage'],
};

export const normHead = (h: string) =>
  h.replace(/[\u200c\u200e\u200f]/g, '').replace(/[يى]/g, 'ی').replace(/ك/g, 'ک').replace(/\s+/g, ' ').trim().toLowerCase();

export const cell = (v: unknown) => (typeof v === 'number' ? String(v) : typeof v === 'boolean' ? (v ? 'بله' : '') : String(v ?? '').trim());
export const intOf = (v: unknown) => Number(normDigits(cell(v)).replace(/[^0-9]/g, '') || 0);

/** Finds the value of a logical column by its Persian/English header aliases (headers are normalized once). */
export function picker(row: Record<string, unknown>, heads: Record<string, string[]>) {
  const norm = new Map<string, unknown>();
  for (const [k, v] of Object.entries(row)) {
    const nk = normHead(k);
    if (!norm.has(nk)) norm.set(nk, v);
  }
  const has = (field: string) => (heads[field] ?? []).some(a => norm.has(normHead(a)));
  const get = (field: string) => {
    for (const a of heads[field] ?? []) {
      const na = normHead(a);
      if (norm.has(na)) return norm.get(na);
    }
    return '';
  };
  return { has, get };
}

/** Turns raw sheet rows into catalog rows; reports which required columns were not found. */
export function parseCatalogSheet(raw: Record<string, unknown>[]): { rows: CatalogRow[]; missing: string[] } {
  if (!raw.length) return { rows: [], missing: [] };
  const first = picker(raw[0], CATALOG_HEADS);
  if (!first.has('name')) return { rows: [], missing: ['نام دارو'] };
  const rows = raw.map(r => {
    const p = picker(r, CATALOG_HEADS);
    return {
      name: cell(p.get('name')),
      manufacturer: cell(p.get('manufacturer')),
      supplier: cell(p.get('supplier')),
      category: cell(p.get('category')),
      unit: cell(p.get('unit')),
      minStock: intOf(p.get('minStock')),
      withdrawalDays: intOf(p.get('withdrawalDays')),
      storage: cell(p.get('storage')),
    };
  });
  return { rows, missing: [] };
}

/** Row-level problems shown before importing. */
export function catalogIssues(rows: CatalogRow[]): string[] {
  const issues: string[] = [];
  rows.forEach((r, i) => {
    const line = i + 2;
    if (r.name.trim().length < 2) issues.push(`ردیف ${line}: نام دارو خالی یا کوتاه است`);
  });
  return issues;
}

/** Exports the current catalog as spreadsheet rows in the same column order as the template. */
export function catalogExportRows(items: { name: string; category: string; unit: string; minStock: number; withdrawalDays: number; storage: string; manufacturerId: string; supplierId: string; active: boolean }[], makerName: (id: string) => string, supName: (id: string) => string): (string | number)[][] {
  return items.map(i => [i.name, makerName(i.manufacturerId) || '', supName(i.supplierId) || '', i.category || '', i.unit || '', i.minStock, i.withdrawalDays, i.storage || '', i.active ? 'فعال' : 'غیرفعال']);
}

import { zite } from 'zitejs/db';
import type { PackagesRecordInput, PackagesRecordType } from 'zitejs/db';
import { ZiteError } from 'zitejs/start';
import { normDigits } from './jalali';
import type { Staff } from './auth.server';

export type Pkg = PackagesRecordType;

/** Writes an audit-log row and one history row per package. */
export async function logEvent(
  staff: Staff,
  e: { type: string; summary: string; locationId?: string; toLocationId?: string; packages?: Pkg[]; text?: string },
) {
  const pk = e.packages ?? [];
  await zite.auditLog.create({
    record: {
      summary: e.summary,
      type: e.type,
      locationId: e.locationId ?? null,
      toLocationId: e.toLocationId ?? null,
      staffId: staff.id,
      staffName: staff.name,
      packageCount: pk.length,
    },
  });
  for (let i = 0; i < pk.length; i += 100) {
    await zite.packageEvents.bulkCreate({
      records: pk.slice(i, i + 100).map(p => ({
        packageId: p.id,
        type: e.type,
        text: e.text ?? e.summary,
        locationId: e.locationId ?? null,
        staffName: staff.name,
      })),
    });
  }
}

/** Updates many packages in parallel batches. */
export async function updatePackages(ids: string[], record: Partial<PackagesRecordInput>) {
  for (let i = 0; i < ids.length; i += 10) {
    await Promise.all(ids.slice(i, i + 10).map(id => zite.packages.update({ id, record })));
  }
}

/** Accepts "P-12", "p12", "۱۲" → serial number 12. */
export function parseSerial(code: string): number | null {
  const v = normDigits(code).toUpperCase().replace(/\s/g, '');
  const m = v.match(/^P-?(\d+)$/) || v.match(/^(\d+)$/);
  return m ? Number(m[1]) : null;
}

export function parseBox(code: string): number | null {
  const m = normDigits(code).toUpperCase().replace(/\s/g, '').match(/^BOX-?(\d+)$/);
  return m ? Number(m[1]) : null;
}

export async function findBySerial(code: string) {
  const n = parseSerial(code);
  if (n === null) throw new ZiteError('BAD_REQUEST', 'کد بسته نامعتبر است');
  const p = await zite.packages.findOne({ filters: { serialNo: n } });
  if (!p) throw new ZiteError('NOT_FOUND', 'بسته‌ای با این سریال پیدا نشد');
  return p;
}

export async function itemsById() {
  const { records } = await zite.items.findAll({ limit: 2000 });
  return new Map(records.map(i => [i.id, i]));
}

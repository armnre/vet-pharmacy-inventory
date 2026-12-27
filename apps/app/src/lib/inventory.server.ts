import { zite } from 'zitejs/db';
import type { PackagesRecordInput, PackagesRecordType } from 'zitejs/db';
import { ZiteError } from 'zitejs/start';
import { normDigits } from './jalali';
import { controlOf, qrPayload, signCode, verifyCode } from './qr.server';
import { serialOf } from './constants';
import type { GeoResult } from './geo';
import type { Staff } from './auth.server';
import { transition, TransitionError, type PkgAction, type PkgFacts, type PkgStatus } from './package-state';

export type Pkg = PackagesRecordType;

/** Writes an audit-log row and one history row per package, both carrying the operation's geolocation. */
export async function logEvent(
  staff: Staff,
  e: { type: string; summary: string; locationId?: string; toLocationId?: string; packages?: Pkg[]; text?: string; geo?: GeoResult | null },
) {
  const pk = e.packages ?? [];
  const g = e.geo ?? null;
  const geoCols = g
    ? {
        lat: g.lat,
        lng: g.lng,
        accuracy: g.accuracy,
        distanceFromCenter: g.distanceFromCenter,
        insideFlag: g.insideFlag,
        exceptionReason: g.exceptionReason,
      }
    : {};
  const summary = g?.exceptionReason ? `${e.summary} · استثنای موقعیت: ${g.exceptionReason}` : e.summary;
  const row = await zite.auditLog.create({
    record: {
      summary,
      type: e.type,
      locationId: e.locationId ?? null,
      toLocationId: e.toLocationId ?? null,
      staffId: staff.id,
      staffName: staff.name,
      packageCount: pk.length,
      ...geoCols,
    },
  });
  for (let i = 0; i < pk.length; i += 100) {
    await zite.packageEvents.bulkCreate({
      records: pk.slice(i, i + 100).map(p => ({
        packageId: p.id,
        type: e.type,
        text: e.text ?? summary,
        locationId: e.locationId ?? null,
        staffName: staff.name,
        auditLogId: row.id,
        ...geoCols,
      })),
    });
  }
  return row;
}

/** Updates many packages in parallel batches. */
/** Updates packages 10 at a time. With `from`, each write is a compare-and-set on that status (B8/B9). */
export async function updatePackages(ids: string[], record: Partial<PackagesRecordInput>, from?: string) {
  for (let i = 0; i < ids.length; i += 10) {
    await Promise.all(
      ids.slice(i, i + 10).map(id => (from ? claimPackage(id, from, record) : zite.packages.update({ id, record }))),
    );
  }
}

type CasClient = { updateIf?: (o: { id: string; expect: Record<string, unknown>; record: Partial<PackagesRecordInput> }) => Promise<boolean> };

/**
 * B8/B9 — compare-and-set on a package: the write only lands while its status is still `from`.
 * On PostgreSQL this is one conditional UPDATE (atomic). On the Zite database, which has no
 * conditional write, it re-reads right before writing, which narrows the race window.
 * Throws CONFLICT when someone else changed the package first.
 */
export async function claimPackage(id: string, from: string, record: Partial<PackagesRecordInput>) {
  const client = zite.packages as unknown as CasClient;
  if (client.updateIf) {
    if (!(await client.updateIf({ id, expect: { status: from }, record }))) {
      throw new ZiteError('CONFLICT', 'وضعیت این بسته همین حالا توسط کاربر دیگری تغییر کرد؛ دوباره اسکن کنید');
    }
    return;
  }
  const now = await zite.packages.findOne({ id });
  if ((now?.status ?? 'active') !== from) throw new ZiteError('CONFLICT', 'وضعیت این بسته همین حالا توسط کاربر دیگری تغییر کرد؛ دوباره اسکن کنید');
  await zite.packages.update({ id, record });
}

/** Strips a QR signature suffix ("P-12.ABCD…" → "P-12") without checking it — for display/parsing only. */
export const bareCode = (code: string) => code.trim().toUpperCase().split('.')[0];

/** Accepts "P-12", "p12", "۱۲" → serial number 12. */
export function parseSerial(code: string): number | null {
  const v = bareCode(normDigits(code)).replace(/\s/g, '');
  const m = v.match(/^P-?(\d+)$/) || v.match(/^(\d+)$/);
  return m ? Number(m[1]) : null;
}

export function parseBox(code: string): number | null {
  const m = bareCode(normDigits(code)).replace(/\s/g, '').match(/^BOX-?(\d+)$/);
  return m ? Number(m[1]) : null;
}

export async function findBySerial(raw: string) {
  const code = await verifyCode(normDigits(raw));
  if (code.startsWith('PK-')) {
    const p = await zite.packages.findOne({ filters: { publicId: code.slice(3) } });
    if (!p) throw new ZiteError('NOT_FOUND', 'بسته‌ای با این QR پیدا نشد');
    return p;
  }
  const n = parseSerial(code);
  if (n === null) throw new ZiteError('BAD_REQUEST', 'کد بسته نامعتبر است');
  const p = await zite.packages.findOne({ filters: { serialNo: n } });
  if (!p) throw new ZiteError('NOT_FOUND', 'بسته‌ای با این سریال پیدا نشد');
  return p;
}

export async function itemsById() {
  const records = await fetchAll(offset => zite.items.findAll({ limit: 2000, offset }));
  return new Map(records.map(i => [i.id, i]));
}

/** Server-side guard over the single state machine: returns the next status or throws a 409 for the visitor. */
export function nextStatus(p: PkgFacts & { serialNo?: unknown }, action: PkgAction, label: string): PkgStatus {
  try {
    return transition(p, action);
  } catch (e) {
    if (e instanceof TransitionError) throw new ZiteError('CONFLICT', `بسته ${String(p.serialNo ?? '')} ${label}`);
    throw e;
  }
}

/** Reads every page (B7): never silently stops at 2000 rows. */
export async function fetchAll<T>(fn: (offset: number) => Promise<{ records: T[]; hasMore: boolean }>) {
  const out: T[] = [];
  for (let offset = 0; ; offset += 2000) {
    const r = await fn(offset);
    out.push(...r.records);
    if (!r.hasMore) break;
  }
  return out;
}

/** What a package label prints: the QR (unguessable), the display serial, and the hand-typing code. */
export async function labelOf(p: { serialNo?: number; publicId?: string }) {
  const serial = serialOf(p.serialNo);
  const code = p.publicId ? `PK-${p.publicId}` : await signCode(serial);
  return { qr: await qrPayload(code), serial, manual: `${serial}-${await controlOf(serial)}` };
}


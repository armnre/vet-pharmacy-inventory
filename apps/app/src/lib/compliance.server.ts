import { zite } from 'zitejs/db';
import { getSettings } from './settings.server';
import { daysUntil, isoPlusDays, todayIso } from './jalali';
import { onHandByItem } from './procurement.server';

export const COLD_MIN = 2;
export const COLD_MAX = 8;
export const isColdOutOfRange = (t: number) => t < COLD_MIN || t > COLD_MAX;

type Note = { kind: string; severity: 'bad' | 'warn' | 'info'; title: string; body: string; dedupeKey: string; locationId?: string };

/** Inserts notifications, skipping any whose dedupeKey already exists (one per alert per day). */
export async function pushNotifications(notes: Note[]) {
  if (!notes.length) return;
  const keys = notes.map(n => n.dedupeKey);
  const { records } = await zite.notifications.findAll({ filters: { dedupeKey: { in: keys } }, limit: keys.length, fields: ['dedupeKey'] });
  const have = new Set(records.map(r => r.dedupeKey));
  const fresh = notes.filter(n => !have.has(n.dedupeKey));
  for (let i = 0; i < fresh.length; i += 100) await zite.notifications.bulkCreate({ records: fresh.slice(i, i + 100).map(n => ({ ...n, read: false })) });
}

/** Builds today's stock alerts: drugs below minimum, and packages expiring within the critical window. */
export async function refreshStockAlerts() {
  // Daily keys and windows follow Tehran's calendar day, not UTC.
  const day = todayIso();
  const st = await getSettings();
  const [items, onHand, expiring] = await Promise.all([
    zite.items.findAll({ filters: { active: true }, limit: 2000 }),
    onHandByItem(),
    zite.sql({ query: `SELECT "itemId" AS id, count(*)::int AS n, min("expiryDate") AS first FROM "Packages" WHERE "status" = 'active' AND "expiryDate" IS NOT NULL AND "expiryDate" <> '' AND "expiryDate" <= $1 GROUP BY 1`, params: [isoPlusDays(st.criticalDays)] }),
  ]);
  const name = new Map(items.records.map(i => [i.id, i.name ?? '']));
  const notes: Note[] = [];
  for (const i of items.records) {
    const h = onHand.get(i.id) ?? 0;
    if ((i.minStock ?? 0) > 0 && h < (i.minStock ?? 0)) notes.push({ kind: 'low', severity: 'warn', title: `کمبود ${i.name}`, body: `موجودی ${h} بسته؛ حداقل ${i.minStock}`, dedupeKey: `low:${i.id}:${day}` });
  }
  for (const r of expiring.rows as { id: string; n: number; first: string }[]) {
    const d = daysUntil(r.first);
    notes.push({ kind: 'expiry', severity: d < 0 ? 'bad' : 'warn', title: `انقضای نزدیک ${name.get(r.id) ?? ''}`, body: `${r.n} بسته؛ نزدیک‌ترین انقضا ${d < 0 ? 'گذشته' : `${d} روز دیگر`}`, dedupeKey: `exp:${r.id}:${day}` });
  }
  await pushNotifications(notes);
}

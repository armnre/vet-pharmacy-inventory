import { zite } from 'zitejs/db';

const DAY = 864e5;
const KEEP_DAYS = 7;
const CLEANUP_EVERY_MS = 3600_000;

/** Deletes up to `max` rows of a table matched by `filters`, 20 at a time. */
async function deleteWhere(
  table: { findAll: (o: { filters: Record<string, unknown>; limit: number }) => Promise<{ records: { id: string }[] }>; delete: (o: { id: string }) => Promise<unknown> },
  filters: Record<string, unknown>,
  max = 2000,
) {
  let n = 0;
  while (n < max) {
    const { records } = await table.findAll({ filters, limit: Math.min(500, max - n) });
    if (!records.length) break;
    for (let i = 0; i < records.length; i += 20) await Promise.all(records.slice(i, i + 20).map(r => table.delete({ id: r.id })));
    n += records.length;
  }
  return n;
}

/**
 * Removes sessions and sign-in codes that expired more than 7 days ago, and sign-in attempts older
 * than 7 days. Returns how many rows went.
 */
export async function cleanupExpiredAuth() {
  const cutoff = new Date(Date.now() - KEEP_DAYS * DAY).toISOString();
  const [sessions, codes, attempts] = await Promise.all([
    deleteWhere(zite.sessions as never, { expiresAt: { lt: cutoff } }),
    deleteWhere(zite.otpCodes as never, { expiresAt: { lt: cutoff } }),
    deleteWhere(zite.loginAttempts as never, { createdAt: { lt: cutoff } }),
  ]);
  const row = await zite.settings.findOne({ filters: { key: 'general' } });
  if (row) await zite.settings.update({ id: row.id, record: { sessionsCleanedAt: new Date().toISOString() } });
  return { sessions, codes, attempts };
}

/** Runs the cleanup at most once an hour (called after a successful sign-in). Never fails the sign-in. */
export async function maybeCleanupExpiredAuth() {
  try {
    const row = await zite.settings.findOne({ filters: { key: 'general' } });
    const last = Date.parse(row?.sessionsCleanedAt ?? '');
    if (Number.isFinite(last) && Date.now() - last < CLEANUP_EVERY_MS) return null;
    return await cleanupExpiredAuth();
  } catch (e) {
    console.error('session cleanup failed', e);
    return null;
  }
}

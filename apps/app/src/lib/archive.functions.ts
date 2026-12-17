import { z } from 'zod';
import { publicFn } from 'zitejs/start';
import { zite } from 'zitejs/db';
import { requireStaff } from './auth.server';
import { logEvent } from './inventory.server';
import { getSettings } from './settings.server';
import { cleanupExpiredAuth } from './sessions.server';

const BATCH = 100;
const ROUNDS = 20; // up to 2000 rows per table per run, so one request stays short; run again for more

/**
 * Moves old history out of the hot tables so lists and reports stay fast as data grows:
 * - package events of finished packages (used / disposed) older than `archiveAfterDays`
 * - non-admin audit log rows older than `archiveAfterDays`
 * and deletes consumption videos older than `videoKeepDays` (the consumption record stays).
 */
export const runArchive = publicFn({ method: 'POST', description: 'Archives old history and removes expired consumption videos (admin only)' })
  .validator(z.object({ token: z.string() }))
  .handler(async ({ data }) => {
    const { staff } = await requireStaff(data.token, { roles: ['admin'] });
    const st = await getSettings();
    const cutoff = new Date(Date.now() - st.archiveAfterDays * 86_400_000).toISOString();
    const videoCutoff = new Date(Date.now() - st.videoKeepDays * 86_400_000).toISOString();
    let events = 0;
    let logs = 0;
    let videos = 0;

    for (let r = 0; r < ROUNDS; r++) {
      const { rows } = await zite.sql({
        query: `SELECT e."id", e."text", e."packageId", e."type", e."locationId", e."staffName", e."createdAt" FROM "PackageEvents" e JOIN "Packages" p ON p."id" = e."packageId" WHERE e."createdAt" < $1 AND p."status" IN ('used', 'disposed') ORDER BY e."createdAt" LIMIT ${BATCH}`,
        params: [cutoff],
      });
      const list = rows as { id: string; text: string | null; packageId: string | null; type: string | null; locationId: string | null; staffName: string | null; createdAt: string }[];
      if (!list.length) break;
      await zite.packageEventsArchive.bulkCreate({ records: list.map(e => ({ originalId: e.id, text: e.text, packageId: e.packageId, type: e.type, locationId: e.locationId, staffName: e.staffName, originalCreatedAt: String(e.createdAt) })) });
      await Promise.all(list.map(e => zite.packageEvents.delete({ id: e.id })));
      events += list.length;
    }

    for (let r = 0; r < ROUNDS; r++) {
      const { rows } = await zite.sql({
        query: `SELECT "id", "summary", "type", "locationId", "toLocationId", "staffId", "staffName", "packageCount", "createdAt" FROM "AuditLog" WHERE "createdAt" < $1 AND "id" NOT IN (SELECT "auditLogId" FROM "PackageEvents" WHERE "auditLogId" IS NOT NULL) ORDER BY "createdAt" LIMIT ${BATCH}`,
        params: [cutoff],
      });
      const list = rows as { id: string; summary: string | null; type: string | null; locationId: string | null; toLocationId: string | null; staffId: string | null; staffName: string | null; packageCount: number | null; createdAt: string }[];
      if (!list.length) break;
      await zite.auditLogArchive.bulkCreate({ records: list.map(l => ({ originalId: l.id, summary: l.summary, type: l.type, locationId: l.locationId, toLocationId: l.toLocationId, staffId: l.staffId, staffName: l.staffName, packageCount: l.packageCount, originalCreatedAt: String(l.createdAt) })) });
      await Promise.all(list.map(l => zite.auditLog.delete({ id: l.id })));
      logs += list.length;
    }

    const { rows: old } = await zite.sql({ query: `SELECT "id" FROM "UsageVideos" WHERE "createdAt" < $1 LIMIT 500`, params: [videoCutoff] });
    for (const v of old as { id: string }[]) {
      await zite.usageVideos.delete({ id: v.id });
      videos++;
    }

    await logEvent(staff, { type: 'admin', summary: `آرشیو داده: ${events} رویداد بسته، ${logs} لاگ، حذف ${videos} فیلم منقضی` });
    return { events, logs, videos };
  });

/** Deletes sessions and sign-in codes that expired over 7 days ago, and old sign-in attempts (admin only). */
export const cleanupSessions = publicFn({ method: 'POST', description: 'Removes long-expired sessions, sign-in codes and sign-in attempts (admin only)' })
  .validator(z.object({ token: z.string() }))
  .handler(async ({ data }) => {
    await requireStaff(data.token, { roles: ['admin'] });
    return cleanupExpiredAuth();
  });

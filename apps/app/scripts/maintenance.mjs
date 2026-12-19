#!/usr/bin/env node
// Daily upkeep for the self-hosted server (cron): deletes consumption videos older than the "keep videos"
// setting (clearing the record's video flag; the consumption record stays) and expired sessions / sign-in codes.
// Prints what it did, one JSON line, for the cron log.  Usage: DATABASE_URL=... node scripts/maintenance.mjs
import pg from 'pg';

const db = new pg.Client({ connectionString: process.env.DATABASE_URL });
await db.connect();
try {
  const s = (await db.query(`SELECT "videoKeepDays" FROM "Settings" ORDER BY "id" LIMIT 1`).catch(() => ({ rows: [] }))).rows[0];
  const keepDays = Number(s?.videoKeepDays) > 0 ? Number(s.videoKeepDays) : 90;
  await db.query('BEGIN');
  const gone = await db.query(`DELETE FROM "UsageVideos" WHERE "createdAt" < now() - make_interval(days => $1) RETURNING "usageId"`, [keepDays]);
  const ids = [...new Set(gone.rows.map(r => r.usageId).filter(Boolean))];
  const flags = ids.length
    ? await db.query(`UPDATE "Usages" u SET "hasVideo" = false WHERE u."id" = ANY($1) AND NOT EXISTS (SELECT 1 FROM "UsageVideos" v WHERE v."usageId" = u."id")`, [ids])
    : { rowCount: 0 };
  const sessions = await db.query(`DELETE FROM "Sessions" WHERE "expiresAt"::timestamptz < now() - interval '7 days'`);
  await db.query('COMMIT');
  const left = (await db.query(`SELECT COALESCE(SUM("size"),0)::float8 AS bytes, count(*)::int AS n FROM "UsageVideos"`)).rows[0];
  console.log(JSON.stringify({ at: new Date().toISOString(), keepDays, videosDeleted: gone.rowCount, flagsCleared: flags.rowCount, sessionsDeleted: sessions.rowCount, videosLeft: left.n, videoMb: Math.round(left.bytes / 1048576) }));
} catch (e) {
  await db.query('ROLLBACK').catch(() => {});
  console.error('maintenance failed:', e.message);
  process.exitCode = 1;
} finally {
  await db.end();
}

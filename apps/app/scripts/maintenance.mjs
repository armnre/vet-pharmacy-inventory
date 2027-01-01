#!/usr/bin/env node
// Daily upkeep for the self-hosted server (cron): removes consumption videos older than the "keep videos"
// setting (their disk files when stored on disk, then the video rows; clearing the record's video flag; the
// consumption record stays) and expired sessions / sign-in codes.
// Prints what it did, one JSON line, for the cron log.  Usage: DATABASE_URL=... [UPLOAD_DIR=...] node scripts/maintenance.mjs
import { unlink } from 'node:fs/promises';
import path from 'node:path';
import pg from 'pg';

const uploadRoot = (process.env.UPLOAD_DIR || '').trim() ? path.resolve(process.env.UPLOAD_DIR.trim()) : '';

/** Removes one stored media file under UPLOAD_DIR (paths escaping the directory are refused). */
async function removeMediaFile(rel) {
  if (!uploadRoot || !rel) return false;
  const abs = path.resolve(uploadRoot, rel);
  if (abs !== uploadRoot && !abs.startsWith(uploadRoot + path.sep)) return false;
  try {
    await unlink(abs);
    return true;
  } catch (e) {
    if (e?.code !== 'ENOENT') console.error('maintenance: media file delete failed:', e instanceof Error ? e.message : e);
    return false;
  }
}

const db = new pg.Client({ connectionString: process.env.DATABASE_URL });
await db.connect();
try {
  const s = (await db.query(`SELECT "videoKeepDays" FROM "Settings" ORDER BY "id" LIMIT 1`).catch(() => ({ rows: [] }))).rows[0];
  const keepDays = Number(s?.videoKeepDays) > 0 ? Number(s.videoKeepDays) : 90;
  const expired = (
    await db.query(`SELECT "id", "usageId", "path", "storage" FROM "UsageVideos" WHERE "createdAt" < now() - make_interval(days => $1)`, [keepDays])
  ).rows;
  await db.query('BEGIN');
  const gone = expired.length
    ? await db.query(`DELETE FROM "UsageVideos" WHERE "id" = ANY($1::text[]) RETURNING "usageId"`, [expired.map(r => r.id)])
    : { rows: [], rowCount: 0 };
  const ids = [...new Set(gone.rows.map(r => r.usageId).filter(Boolean))];
  const flags = ids.length
    ? await db.query(`UPDATE "Usages" u SET "hasVideo" = false WHERE u."id" = ANY($1) AND NOT EXISTS (SELECT 1 FROM "UsageVideos" v WHERE v."usageId" = u."id")`, [ids])
    : { rowCount: 0 };
  const sessions = await db.query(`DELETE FROM "Sessions" WHERE "expiresAt"::timestamptz < now() - interval '7 days'`);
  await db.query('COMMIT');
  // files go only after the rows are gone, so a failed commit never leaves a row pointing at a missing file
  let filesDeleted = 0;
  for (const r of expired) if (r.storage === 'disk' && (await removeMediaFile(r.path))) filesDeleted++;
  const left = (await db.query(`SELECT COALESCE(SUM("size"),0)::float8 AS bytes, count(*)::int AS n FROM "UsageVideos"`)).rows[0];
  console.log(JSON.stringify({ at: new Date().toISOString(), keepDays, videosDeleted: gone.rowCount, filesDeleted, flagsCleared: flags.rowCount, sessionsDeleted: sessions.rowCount, videosLeft: left.n, videoMb: Math.round(left.bytes / 1048576) }));
} catch (e) {
  await db.query('ROLLBACK').catch(() => {});
  console.error('maintenance failed:', e.message);
  process.exitCode = 1;
} finally {
  await db.end();
}

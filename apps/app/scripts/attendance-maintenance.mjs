#!/usr/bin/env node
// Attendance maintenance for the self-hosted / shared server (cron, e.g. every 10 minutes):
//   1) auto-closes open attendance sessions older than Settings."attendanceAutoCloseHours"
//      (checkout assumed at the deadline, flagged "auto_close", notification + audit log);
//   2) clears raw coordinates (lat/lng/accuracy) of attendance events older than
//      Settings."attendanceRetentionDays" — inside/distance stay, nothing is deleted;
//   3) purges the photo/video content of proofs older than "attendanceRetentionDays": the disk file is removed
//      (UPLOAD_DIR) and "data"/"path" are cleared while the row (kind/size/date) stays with "purgedAt".
// Prints what it did as one JSON line.  Usage: DATABASE_URL=... [UPLOAD_DIR=...] node scripts/attendance-maintenance.mjs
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
    if (e?.code !== 'ENOENT') console.error('attendance-maintenance: media file delete failed:', e instanceof Error ? e.message : e);
    return false;
  }
}

const fa = v => String(v ?? '').replace(/\d/g, d => '۰۱۲۳۴۵۶۷۸۹'[Number(d)]);
const parseFlags = raw => {
  try {
    const a = JSON.parse(raw || '[]');
    return Array.isArray(a) ? a.filter(x => typeof x === 'string') : [];
  } catch {
    return [];
  }
};

if (!process.env.DATABASE_URL) {
  console.error('DATABASE_URL is not set');
  process.exit(1);
}
const db = new pg.Client({ connectionString: process.env.DATABASE_URL });
await db.connect();
try {
  const st = (await db.query(`SELECT "attendanceAutoCloseHours", "attendanceRetentionDays" FROM "Settings" ORDER BY "id" LIMIT 1`)).rows[0] ?? {};
  const autoCloseHours = Number(st.attendanceAutoCloseHours) > 0 ? Number(st.attendanceAutoCloseHours) : 14;
  const retentionDays = Number(st.attendanceRetentionDays) > 0 ? Number(st.attendanceRetentionDays) : 365;

  await db.query('BEGIN');

  const stale = await db.query(
    `SELECT s."id", s."staffId", s."locationId", s."pointInId", s."pointOutId", s."checkInAt", s."flags",
            st."name" AS "staffName", l."name" AS "locationName"
       FROM "attendance_sessions" s
       LEFT JOIN "Staff" st ON st."id" = s."staffId"
       LEFT JOIN "Locations" l ON l."id" = s."locationId"
      WHERE s."status" = 'open' AND s."checkOutAt" IS NULL
        AND s."checkInAt" < now() - make_interval(mins => $1::int)
      ORDER BY s."checkInAt"
      LIMIT 2000`,
    [Math.round(autoCloseHours * 60)],
  );
  let closed = 0;
  for (const s of stale.rows) {
    const checkInMs = new Date(s.checkInAt).getTime();
    const autoOut = new Date(checkInMs + autoCloseHours * 3600_000);
    const durationMin = Math.round(autoCloseHours * 60);
    const flags = [...new Set([...parseFlags(s.flags), 'auto_close'])];
    // conditional update: a checkout that landed meanwhile wins
    const won = await db.query(
      `UPDATE "attendance_sessions"
          SET "checkOutAt" = $2, "durationMin" = $3, "status" = 'auto_closed', "flags" = $4
        WHERE "id" = $1 AND "checkOutAt" IS NULL
        RETURNING "id"`,
      [s.id, autoOut.toISOString(), durationMin, JSON.stringify(flags)],
    );
    if (!won.rowCount) continue;
    await db.query(
      `INSERT INTO "attendance_events"
         ("sessionId", "staffId", "pointId", "locationId", "type", "at", "status", "flags", "note", "createdVia")
       VALUES ($1, $2, $3, $4, 'out', $5, 'flagged', '["auto_close"]', $6, 'auto_close')`,
      [s.id, s.staffId, s.pointOutId ?? s.pointInId ?? null, s.locationId, autoOut.toISOString(), `بستن خودکار پس از ${autoCloseHours} ساعت بدون ثبت خروج`],
    );
    const lname = s.locationName ?? '';
    const person = s.staffName ?? '';
    await db.query(
      `INSERT INTO "Notifications" ("kind", "severity", "title", "body", "dedupeKey", "locationId", "read")
       VALUES ('attendance', 'warn', 'بستن خودکار حضور', $1, $2, $3, false)
       ON CONFLICT ("dedupeKey") DO NOTHING`,
      [`${person} در ${lname}: خروج ثبت نشد و نشست به‌صورت خودکار بسته شد`, `att_auto:${s.id}`, s.locationId],
    );
    await db.query(
      `INSERT INTO "AuditLog" ("type", "summary", "locationId", "staffId", "staffName", "packageCount")
       VALUES ('attendance', $1, $2, $3, $4, 0)`,
      [`بستن خودکار نشست حضور ${person} در ${lname} پس از ${fa(autoCloseHours)} ساعت`, s.locationId, s.staffId, person],
    );
    closed++;
  }

  const cutoffIso = new Date(Date.now() - retentionDays * 864e5).toISOString();
  let purged = 0;
  for (let round = 0; round < 40; round++) {
    const batch = await db.query(
      `UPDATE "attendance_events"
          SET "lat" = NULL, "lng" = NULL, "accuracy" = NULL
        WHERE "id" IN (
          SELECT "id" FROM "attendance_events"
           WHERE "at" < $1::timestamptz AND ("lat" IS NOT NULL OR "lng" IS NOT NULL OR "accuracy" IS NOT NULL)
           ORDER BY "at"
           LIMIT 500
        )
        RETURNING "id"`,
      [cutoffIso],
    );
    purged += batch.rowCount;
    if (batch.rowCount < 500) break;
  }
  if (purged) {
    await db.query(
      `INSERT INTO "AuditLog" ("type", "summary", "staffName", "packageCount")
       VALUES ('attendance', $1, 'سامانه', 0)`,
      [`پاک‌سازی مختصات خام ${fa(purged)} رویداد حضور قدیمی‌تر از ${fa(retentionDays)} روز (داخل/فاصله حفظ شد)`],
    );
  }

  // Proof media past the retention window: the row stays (kind/size/date), only the heavy content is cleared
  // (data/path nulled, purgedAt stamped); disk files are unlinked after COMMIT.
  let purgedProofs = 0;
  const proofFiles = [];
  for (let round = 0; round < 40; round++) {
    const old = await db.query(
      `SELECT "id", "path", "storage" FROM "attendance_proofs"
        WHERE "createdAt" < $1::timestamptz AND ("data" IS NOT NULL OR "path" IS NOT NULL)
        ORDER BY "createdAt"
        LIMIT 200`,
      [cutoffIso],
    );
    if (!old.rowCount) break;
    for (const r of old.rows) if (r.storage === 'disk' && r.path) proofFiles.push(r.path);
    const batch = await db.query(
      `UPDATE "attendance_proofs" SET "data" = NULL, "path" = NULL, "purgedAt" = now() WHERE "id" = ANY($1::text[])`,
      [old.rows.map(r => r.id)],
    );
    purgedProofs += batch.rowCount;
    if (old.rowCount < 200) break;
  }
  if (purgedProofs) {
    await db.query(
      `INSERT INTO "AuditLog" ("type", "summary", "staffName", "packageCount")
       VALUES ('attendance', $1, 'سامانه', 0)`,
      [`پاک‌سازی محتوای ${fa(purgedProofs)} عکس/فیلم حضور قدیمی‌تر از ${fa(retentionDays)} روز (سابقه حفظ شد)`],
    );
  }

  await db.query('COMMIT');
  let filesDeleted = 0;
  for (const rel of proofFiles) if (await removeMediaFile(rel)) filesDeleted++;
  console.log(JSON.stringify({ at: new Date().toISOString(), autoCloseHours, retentionDays, closed, purged, purgedProofs, filesDeleted }));
} catch (e) {
  await db.query('ROLLBACK').catch(() => {});
  console.error('attendance maintenance failed:', e.message);
  process.exitCode = 1;
} finally {
  await db.end();
}

#!/usr/bin/env node
// D5 — moves legacy base64 media (data URLs inside database rows) to files under UPLOAD_DIR, using the same
// layout as new uploads (attendance/<YYYY>/<MM>/<uuid>.<ext>, videos/<YYYY>/<MM>/<uuid>.<ext>).
// A row changes only after its file is written and read back with the same sha256: then "data" is set to NULL and
// "storage"='disk', "path", "sha256" are filled. Rows are never deleted; a row whose write fails stays untouched
// (still readable from the database) and is retried on the next run. Idempotent.
// Usage: DATABASE_URL=... UPLOAD_DIR=/path/uploads node scripts/migrate-media.mjs [--dry-run]
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import pg from 'pg';

const dryRun = process.argv.includes('--dry-run');
const uploadDir = (process.env.UPLOAD_DIR || '').trim();
if (!uploadDir) {
  console.error('UPLOAD_DIR is not set');
  process.exit(1);
}
if (!process.env.DATABASE_URL) {
  console.error('DATABASE_URL is not set');
  process.exit(1);
}

const EXT = {
  'image/jpeg': 'jpg', 'image/jpg': 'jpg', 'image/png': 'png', 'image/webp': 'webp',
  'video/webm': 'webm', 'video/mp4': 'mp4', 'video/quicktime': 'mov',
};
const TARGETS = [
  { table: 'attendance_proofs', key: 'proofs', subdir: 'attendance' },
  { table: 'UsageVideos', key: 'videos', subdir: 'videos' },
];
const ROOT = path.resolve(uploadDir);

function absInUploadDir(rel) {
  const abs = path.resolve(ROOT, rel);
  if (abs !== ROOT && !abs.startsWith(ROOT + path.sep)) throw new Error('media path escapes UPLOAD_DIR');
  return abs;
}

function parseDataUrl(s) {
  const m = /^data:([a-z0-9.+-]+\/[a-z0-9.+-]+)(?:;[^,]*)?;base64,([\s\S]*)$/i.exec(s);
  if (!m) return null;
  return { mime: m[1].toLowerCase(), bytes: Buffer.from(m[2], 'base64') };
}

const sha256 = buf => createHash('sha256').update(buf).digest('hex');

const db = new pg.Client({ connectionString: process.env.DATABASE_URL });
await db.connect();
const summary = { at: new Date().toISOString(), dryRun, uploadDir, proofs: { migrated: 0, bytes: 0, failed: 0 }, videos: { migrated: 0, bytes: 0, failed: 0 } };
let exitCode = 0;
try {
  for (const t of TARGETS) {
    const out = summary[t.key];
    const skipIds = [];
    for (let round = 0; round < 100000; round++) {
      const { rows } = await db.query(
        `SELECT "id", "mimeType", "data", "createdAt" FROM "${t.table}"
          WHERE "data" LIKE 'data:%' AND ("storage" IS NULL OR "storage" <> 'disk') AND NOT ("id" = ANY($1::text[]))
          ORDER BY "createdAt", "id" LIMIT 25`,
        [skipIds],
      );
      if (!rows.length) break;
      for (const r of rows) {
        skipIds.push(r.id);
        try {
          const parsed = parseDataUrl(r.data);
          if (!parsed) throw new Error('stored data is not a base64 data URL');
          const hash = sha256(parsed.bytes);
          const day = r.createdAt && Number.isFinite(Date.parse(r.createdAt)) ? new Date(r.createdAt) : new Date();
          const rel = path.posix.join(t.subdir, String(day.getUTCFullYear()), String(day.getUTCMonth() + 1).padStart(2, '0'), `${randomUUID()}.${EXT[parsed.mime] ?? 'bin'}`);
          if (!dryRun) {
            const abs = absInUploadDir(rel);
            await mkdir(path.dirname(abs), { recursive: true });
            const tmp = `${abs}.tmp`;
            await writeFile(tmp, parsed.bytes, { mode: 0o640 });
            await rename(tmp, abs);
            let back;
            try {
              back = await readFile(abs);
            } catch (e) {
              await unlink(abs).catch(() => {});
              throw e;
            }
            if (back.length !== parsed.bytes.length || sha256(back) !== hash) {
              await unlink(abs).catch(() => {});
              throw new Error('verification of the written file failed');
            }
            await db.query(
              `UPDATE "${t.table}"
                  SET "storage" = 'disk', "path" = $2, "sha256" = $3, "data" = NULL,
                      "size" = CASE WHEN "size" IS NULL OR "size" = 0 THEN $4 ELSE "size" END
                WHERE "id" = $1`,
              [r.id, rel, hash, parsed.bytes.length],
            );
          }
          out.migrated++;
          out.bytes += parsed.bytes.length;
        } catch (e) {
          out.failed++;
          exitCode = 1;
          console.error(`migrate-media: row ${r.id} of ${t.table} failed:`, e instanceof Error ? e.message : e);
        }
      }
    }
  }
  const left = (await db.query(`SELECT
      (SELECT count(*)::int FROM "attendance_proofs" WHERE "data" LIKE 'data:%' AND ("storage" IS NULL OR "storage" <> 'disk')) AS "proofsLeft",
      (SELECT count(*)::int FROM "UsageVideos" WHERE "data" LIKE 'data:%' AND ("storage" IS NULL OR "storage" <> 'disk')) AS "videosLeft"`)).rows[0];
  summary.remaining = { proofs: left.proofsLeft, videos: left.videosLeft };
} catch (e) {
  console.error('migrate-media failed:', e instanceof Error ? e.message : e);
  exitCode = 1;
} finally {
  await db.end();
}
console.log(JSON.stringify(summary));
if (exitCode) process.exitCode = exitCode;

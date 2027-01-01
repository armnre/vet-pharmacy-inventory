/**
 * D5 — media (attendance proofs and consumption videos) on disk.
 *
 * When UPLOAD_DIR is configured (production: /srv/sites/vetpharm/shared/uploads) new media is written there as
 * files and the database row keeps only metadata + the relative path; otherwise (local dev, tests) the data URL
 * is stored in the row exactly as before (DB fallback). Every video write is guarded by VIDEO_QUOTA_MB (default
 * 512 MB) and every disk write by a free-space floor (3 GB): when either is hit the operation is refused and
 * administrators get an in-app notification.
 */
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, statfs, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { zite } from 'zitejs/db';
import { ZiteError } from 'zitejs/start';
import { pushNotifications } from './compliance.server';

/** Free-space floor for the volume holding UPLOAD_DIR (MEDIA_MIN_FREE_MB overrides it for tests). */
export const MIN_FREE_DISK_MB = 3072;
const DEFAULT_VIDEO_QUOTA_MB = 512;

export type MediaKind = 'usage_video' | 'attendance_photo' | 'attendance_video';

const SUBDIR: Record<MediaKind, string> = { usage_video: 'videos', attendance_photo: 'attendance', attendance_video: 'attendance' };

const EXT: Record<string, string> = {
  'image/jpeg': 'jpg', 'image/jpg': 'jpg', 'image/png': 'png', 'image/webp': 'webp',
  'video/webm': 'webm', 'video/mp4': 'mp4', 'video/quicktime': 'mov',
};
const MIME: Record<string, string> = {
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp',
  webm: 'video/webm', mp4: 'video/mp4', mov: 'video/quicktime',
};

export function uploadDir(): string {
  return (process.env.UPLOAD_DIR || process.env.ZITE_UPLOAD_DIR || '').trim();
}

export function videoQuotaMb(): number {
  const mb = Number(process.env.VIDEO_QUOTA_MB || process.env.ZITE_VIDEO_QUOTA_MB || DEFAULT_VIDEO_QUOTA_MB);
  return Number.isFinite(mb) && mb > 0 ? mb : DEFAULT_VIDEO_QUOTA_MB;
}

export function videoQuotaBytes(): number {
  return Math.round(videoQuotaMb() * 1024 * 1024);
}

export function minFreeDiskBytes(): number {
  const mb = Number(process.env.MEDIA_MIN_FREE_MB || MIN_FREE_DISK_MB);
  return (Number.isFinite(mb) && mb >= 0 ? mb : MIN_FREE_DISK_MB) * 1024 * 1024;
}

/** Bytes of videos currently kept: consumption videos + attendance video proofs (disk and database rows alike). */
export async function videoBytesUsed(): Promise<number> {
  const { rows } = await zite.sql({
    query: `SELECT (
      (SELECT COALESCE(SUM("size"), 0)::float8 FROM "UsageVideos" WHERE "purgedAt" IS NULL) +
      (SELECT COALESCE(SUM("size"), 0)::float8 FROM "attendance_proofs" WHERE "kind" = 'video' AND "purgedAt" IS NULL)
    ) AS n`,
  });
  return Number((rows[0] as { n: number } | undefined)?.n ?? 0);
}

const fmtMb = (bytes: number) => `${Math.round(bytes / 1048576)} مگابایت`;

/** In-app notification for administrators (one per day per reason), also written to the console log. */
export async function notifyMediaGuard(reason: 'quota' | 'disk', detail: string): Promise<void> {
  console.error(`media guard (${reason}): ${detail}`);
  try {
    const day = new Date().toISOString().slice(0, 10);
    await pushNotifications([
      {
        kind: 'storage',
        severity: 'bad',
        title: reason === 'quota' ? 'پر شدن سهمیهٔ ذخیرهٔ ویدئو' : 'کمبود فضای دیسک برای ذخیرهٔ مدرک',
        body: detail,
        dedupeKey: `media_guard:${reason}:${day}`,
      },
    ]);
  } catch (e) {
    console.error('media guard notification failed', e instanceof Error ? e.message : e);
  }
}

export async function freeDiskBytes(dir: string): Promise<number | null> {
  try {
    const s = await statfs(dir);
    return Number(s.bavail) * Number(s.bsize);
  } catch {
    return null;
  }
}

/**
 * Pre-flight check before accepting a photo/video: when UPLOAD_DIR is set the disk must keep at least
 * 3 GB free; videos also count against VIDEO_QUOTA_MB. Refusal notifies administrators. No-op in DB fallback mode.
 */
export async function ensureMediaCapacity(opts: { video: boolean; size: number }): Promise<void> {
  const dir = uploadDir();
  if (!dir) return;
  const free = await freeDiskBytes(dir);
  if (free !== null && free < minFreeDiskBytes()) {
    const detail = `فضای آزاد دیسک ${fmtMb(free)} است (حداقل ${fmtMb(minFreeDiskBytes())} لازم است)؛ ذخیرهٔ فیلم/عکس جدید رد شد.`;
    await notifyMediaGuard('disk', detail);
    throw new ZiteError('CONFLICT', 'فضای دیسک سرور برای ذخیرهٔ فیلم یا عکس کافی نیست؛ به مدیر اطلاع دهید.');
  }
  if (opts.video) {
    const quota = videoQuotaBytes();
    if ((await videoBytesUsed()) + opts.size > quota) {
      const detail = `سهمیهٔ ویدئو (${fmtMb(quota)}) پر است؛ ذخیرهٔ ویدئوی جدید رد شد. ویدئوهای قدیمی‌تر پاک‌سازی شوند.`;
      await notifyMediaGuard('quota', detail);
      throw new ZiteError('CONFLICT', 'فضای ذخیرهٔ فیلم پر است؛ به مدیر اطلاع دهید تا فیلم‌های قدیمی پاک شوند.');
    }
  }
}

export function parseDataUrl(dataUrl: string): { mime: string; bytes: Buffer } | null {
  const m = /^data:([a-z0-9.+-]+\/[a-z0-9.+-]+)(?:;[^,]*)?;base64,([\s\S]*)$/i.exec(dataUrl);
  if (!m) return null;
  return { mime: m[1].toLowerCase(), bytes: Buffer.from(m[2], 'base64') };
}

export function extForMime(mimeType: string): string {
  return EXT[mimeType.toLowerCase()] ?? 'bin';
}

export function mimeForPath(rel: string): string {
  const ext = path.extname(rel).slice(1).toLowerCase();
  return MIME[ext] ?? 'application/octet-stream';
}

/** Resolves a stored relative path inside UPLOAD_DIR, refusing any `..` escape. */
function resolveInUploadDir(rel: string): string {
  const dir = path.resolve(uploadDir());
  const abs = path.resolve(dir, rel);
  if (abs !== dir && !abs.startsWith(dir + path.sep)) throw new Error('media path escapes the upload directory');
  return abs;
}

export type StoredMedia = { storage: 'disk' | 'db'; path: string | null; data: string | null; sha256: string | null; size: number };

/**
 * Stores validated media. With UPLOAD_DIR set the bytes go to a dated file under the upload directory; if the
 * directory is not configured (dev/tests) or the write itself fails unexpectedly, the data URL is kept in the
 * database row instead (fallback). Capacity is checked up-front by the caller via ensureMediaCapacity().
 */
export async function storeMedia(kind: MediaKind, dataUrl: string, mimeType: string): Promise<StoredMedia> {
  const parsed = parseDataUrl(dataUrl);
  const bytes = parsed?.bytes ?? Buffer.alloc(0);
  const hash = createHash('sha256').update(bytes).digest('hex');
  const dir = uploadDir();
  if (!dir) return { storage: 'db', path: null, data: dataUrl, sha256: hash, size: bytes.length };
  try {
    const now = new Date();
    const rel = path.posix.join(SUBDIR[kind], String(now.getUTCFullYear()), String(now.getUTCMonth() + 1).padStart(2, '0'), `${randomUUID()}.${extForMime(mimeType)}`);
    const abs = resolveInUploadDir(rel);
    await mkdir(path.dirname(abs), { recursive: true });
    await writeFile(abs, bytes, { mode: 0o640 });
    return { storage: 'disk', path: rel, data: null, sha256: hash, size: bytes.length };
  } catch (e) {
    console.error('media disk write failed; falling back to the database:', e instanceof Error ? e.message : e);
    return { storage: 'db', path: null, data: dataUrl, sha256: hash, size: bytes.length };
  }
}

/** Reads the stored bytes of a proof/video row: from the file when on disk, else from the data URL column. */
export async function readMedia(row: { storage?: string | null; path?: string | null; data?: string | null; mimeType?: string | null }): Promise<{ bytes: Buffer; mimeType: string } | null> {
  if (row.storage === 'disk' && row.path && uploadDir()) {
    try {
      const bytes = await readFile(resolveInUploadDir(row.path));
      return { bytes, mimeType: row.mimeType || mimeForPath(row.path) };
    } catch (e) {
      console.error('media file is missing on disk:', e instanceof Error ? e.message : e);
      return null;
    }
  }
  if (row.data) {
    const parsed = parseDataUrl(row.data);
    if (parsed) return { bytes: parsed.bytes, mimeType: row.mimeType || parsed.mime };
  }
  return null;
}

/** Removes a stored file (retention cleanup). The DB row stays; its path/purgedAt are updated by the caller. */
export async function deleteMediaFile(rel: string | null | undefined): Promise<boolean> {
  if (!rel || !uploadDir()) return false;
  try {
    await unlink(resolveInUploadDir(rel));
    return true;
  } catch (e) {
    const code = (e as { code?: string })?.code;
    if (code !== 'ENOENT') console.error('media file delete failed:', e instanceof Error ? e.message : e);
    return false;
  }
}

/** Absolute path of a stored media file (for scripts/tests); null when it is not a disk row. */
export function mediaAbsPath(rel: string | null | undefined): string | null {
  if (!rel || !uploadDir()) return null;
  try {
    return resolveInUploadDir(rel);
  } catch {
    return null;
  }
}

import { zite } from 'zitejs/db';
import { deleteMediaFile, videoBytesUsed as usedVideoBytes, videoQuotaBytes as quotaVideoBytes } from './media.server';

/** Total space videos may take (VIDEO_QUOTA_MB, default 512 MB): the disk guard for evidence videos. */
export const videoQuotaBytes = quotaVideoBytes;

/** Bytes of videos currently kept (consumption videos + attendance video proofs, disk and database rows). */
export const videoBytesUsed = usedVideoBytes;

/** Removes videos older than `cutoff` (files on disk and their rows) and clears the video flag on their consumption records. */
export async function purgeVideosBefore(cutoff: string, limit = 500) {
  const { rows } = await zite.sql({ query: `SELECT "id", "usageId", "path", "storage" FROM "UsageVideos" WHERE "createdAt" < $1 ORDER BY "createdAt" LIMIT ${Math.floor(limit)}`, params: [cutoff] });
  const list = rows as { id: string; usageId: string | null; path: string | null; storage: string | null }[];
  for (const v of list) {
    if (v.storage === 'disk') await deleteMediaFile(v.path);
    await zite.usageVideos.delete({ id: v.id });
  }
  const usageIds = [...new Set(list.map(v => v.usageId).filter((x): x is string => !!x))];
  if (usageIds.length) {
    const { rows: left } = await zite.sql({ query: `SELECT DISTINCT "usageId" FROM "UsageVideos" WHERE "usageId" = ANY($1)`, params: [usageIds] });
    const keep = new Set((left as { usageId: string }[]).map(r => r.usageId));
    await Promise.all(usageIds.filter(id => !keep.has(id)).map(id => zite.usages.update({ id, record: { hasVideo: false } })));
  }
  return list.length;
}

import { zite } from 'zitejs/db';

/** Total space consumption videos may take (VIDEO_QUOTA_MB, default 2 GB): the disk guard for evidence videos. */
export function videoQuotaBytes() {
  const mb = Number(process.env.VIDEO_QUOTA_MB || process.env.ZITE_VIDEO_QUOTA_MB || 2048);
  return (Number.isFinite(mb) && mb > 0 ? mb : 2048) * 1024 * 1024;
}

export async function videoBytesUsed() {
  const { rows } = await zite.sql({ query: `SELECT COALESCE(SUM("size"), 0)::float8 AS n FROM "UsageVideos"` });
  return Number((rows[0] as { n: number } | undefined)?.n ?? 0);
}

/** Deletes videos older than `cutoff` and clears the video flag on their consumption records (which stay). */
export async function purgeVideosBefore(cutoff: string, limit = 500) {
  const { rows } = await zite.sql({ query: `SELECT "id", "usageId" FROM "UsageVideos" WHERE "createdAt" < $1 ORDER BY "createdAt" LIMIT ${Math.floor(limit)}`, params: [cutoff] });
  const list = rows as { id: string; usageId: string | null }[];
  for (const v of list) await zite.usageVideos.delete({ id: v.id });
  const usageIds = [...new Set(list.map(v => v.usageId).filter((x): x is string => !!x))];
  if (usageIds.length) {
    const { rows: left } = await zite.sql({ query: `SELECT DISTINCT "usageId" FROM "UsageVideos" WHERE "usageId" = ANY($1)`, params: [usageIds] });
    const keep = new Set((left as { usageId: string }[]).map(r => r.usageId));
    await Promise.all(usageIds.filter(id => !keep.has(id)).map(id => zite.usages.update({ id, record: { hasVideo: false } })));
  }
  return list.length;
}

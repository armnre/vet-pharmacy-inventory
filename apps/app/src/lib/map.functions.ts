import { z } from 'zod';
import { publicFn } from 'zitejs/start';
import { zite } from 'zitejs/db';
import { allLocations, locName, requireStaff } from './auth.server';
import { loadFences } from './geo.server';
import { ROLE_NAMES, type Role } from './constants';

const tok = z.object({ token: z.string() });

/** Fence centres for the map overlay (geofences are tiny; one read per request). */
async function fenceCentres() {
  const [rows, locs] = await Promise.all([loadFences(), allLocations()]);
  return rows.map(f => ({
    lat: f.lat,
    lng: f.lng,
    radiusM: f.radiusM,
    scopeType: f.scopeType,
    label: f.scopeType === 'role' ? ROLE_NAMES[f.scopeId as Role] ?? f.scopeId : locName(locs, f.scopeId),
  }));
}

/** Tile address comes from the environment (TILE_URL); empty = plain background, the map still works. */
export const getMapMeta = publicFn({ method: 'GET', description: 'Map configuration (tile URL) for the operations map' })
  .validator(tok)
  .handler(async ({ data }) => {
    await requireStaff(data.token, { perm: 'map-view' });
    return { tileUrl: (process.env.TILE_URL || '').trim() };
  });

/**
 * Aggregated operations for the map — grouping happens in SQL (rounded ~110 m grid),
 * so the server never streams every row to the browser.
 * Managers (admin) and viewers only.
 */
export const getMapData = publicFn({ method: 'GET', description: 'Aggregated operation points + out-of-geofence events for the map' })
  .validator(
    tok.extend({
      from: z.string().optional(),
      to: z.string().optional(),
      types: z.array(z.string()).optional(),
      locationId: z.string().optional(),
      itemId: z.string().optional(),
    }),
  )
  .handler(async ({ data }) => {
    const { staff: me } = await requireStaff(data.token, { perm: 'map-view', roles: ['admin', 'viewer'] });

    const from = data.from || new Date(Date.now() - 30 * 864e5).toISOString();
    const to = data.to || new Date().toISOString();
    const params: unknown[] = [from, to];
    const where: string[] = [`"createdAt" >= $1::timestamptz`, `"createdAt" <= $2::timestamptz`];
    const geoWhere: string[] = [...where];

    // Section H: attendance events live in their own table; they join the map only when the «حضور و غیاب» filter is on.
    const wantsAttendance = Boolean(data.types?.includes('attendance')) && me.permissions.includes('attendance.view');
    const opTypes = data.types?.filter(t => t !== 'attendance') ?? [];
    if (data.types?.length) {
      if (opTypes.length) {
        params.push(opTypes);
        where.push(`"type" = ANY($${params.length})`);
        geoWhere.push(`"type" = ANY($${params.length})`);
      } else {
        where.push('FALSE');
        geoWhere.push('FALSE');
      }
    }
    if (data.locationId) {
      params.push(data.locationId);
      where.push(`"locationId" = $${params.length}`);
      geoWhere.push(`"locationId" = $${params.length}`);
    }
    if (data.itemId) {
      params.push(data.itemId);
      const sub = `"id" IN (SELECT "auditLogId" FROM "PackageEvents" WHERE "auditLogId" IS NOT NULL AND "packageId" IN (SELECT "id" FROM "Packages" WHERE "itemId" = $${params.length}))`;
      where.push(sub);
      geoWhere.push(sub);
    }

    const pointSql = `
      SELECT round("lat"::numeric, 3)::float8 AS lat,
             round("lng"::numeric, 3)::float8 AS lng,
             "type" AS type,
             "locationId" AS "locationId",
             count(*)::int AS n
      FROM "AuditLog"
      WHERE "lat" IS NOT NULL AND "lng" IS NOT NULL AND ${where.join(' AND ')}
      GROUP BY 1, 2, 3, 4
      ORDER BY n DESC`;

    const outsideSql = `
      SELECT id, summary, type, "locationId", "toLocationId", "staffName", "createdAt",
             lat, lng, accuracy, "distanceFromCenter", "insideFlag", "exceptionReason"
      FROM "AuditLog"
      WHERE ("insideFlag" = false OR "exceptionReason" IS NOT NULL) AND ${geoWhere.join(' AND ')}
      ORDER BY "createdAt" DESC
      LIMIT 200`;

    const attParams: unknown[] = [from, to];
    const attWhere: string[] = [`e."at" >= $1::timestamptz`, `e."at" <= $2::timestamptz`, `e."lat" IS NOT NULL`, `e."lng" IS NOT NULL`];
    if (data.locationId) {
      attParams.push(data.locationId);
      attWhere.push(`e."locationId" = $${attParams.length}`);
    }
    if (data.itemId) attWhere.push('FALSE');
    const attPointSql = `
      SELECT round(e."lat"::numeric, 3)::float8 AS lat,
             round(e."lng"::numeric, 3)::float8 AS lng,
             'attendance' AS type,
             e."locationId" AS "locationId",
             count(*)::int AS n
      FROM "attendance_events" e
      WHERE ${attWhere.join(' AND ')}
      GROUP BY 1, 2, 3, 4
      ORDER BY n DESC`;
    const attOutsideSql = `
      SELECT e.id, e.type, e."locationId", e."at", e.lat, e.lng, e.accuracy, e."distance", e."inside",
             COALESCE(s.name, '—') AS "staffName"
      FROM "attendance_events" e
      LEFT JOIN "Staff" s ON s.id = e."staffId"
      WHERE (e."inside" = false OR e."status" IN ('flagged', 'outside')) AND ${attWhere.join(' AND ')}
      ORDER BY e."at" DESC
      LIMIT 200`;
    const emptyRows = Promise.resolve({ rows: [] as Record<string, unknown>[] });

    const [pts, out, fences, attPts, attOut] = await Promise.all([
      zite.sql({ query: pointSql, params }),
      zite.sql({ query: outsideSql, params }),
      fenceCentres(),
      wantsAttendance ? zite.sql({ query: attPointSql, params: attParams }) : emptyRows,
      wantsAttendance ? zite.sql({ query: attOutsideSql, params: attParams }) : emptyRows,
    ]);

    const auditOutside = out.rows.map(r => ({
      id: String(r.id),
      summary: String(r.summary ?? ''),
      type: String(r.type ?? ''),
      locationId: String(r.locationId ?? ''),
      staffName: String(r.staffName ?? ''),
      createdAt: String(r.createdAt ?? ''),
      lat: r.lat === null || r.lat === undefined ? null : Number(r.lat),
      lng: r.lng === null || r.lng === undefined ? null : Number(r.lng),
      accuracy: r.accuracy === null || r.accuracy === undefined ? null : Number(r.accuracy),
      distanceFromCenter: r.distanceFromCenter === null || r.distanceFromCenter === undefined ? null : Number(r.distanceFromCenter),
      insideFlag: r.insideFlag === null || r.insideFlag === undefined ? null : Boolean(r.insideFlag),
      exceptionReason: r.exceptionReason === null || r.exceptionReason === undefined ? null : String(r.exceptionReason),
    }));
    const attOutside = attOut.rows.map(r => {
      const at = r.at instanceof Date ? r.at : new Date(String(r.at ?? ''));
      const atIso = Number.isFinite(at.getTime()) ? at.toISOString() : '';
      const kind = String(r.type ?? '') === 'out' ? 'خروج' : 'ورود';
      const dist = r.distance === null || r.distance === undefined ? null : Number(r.distance);
      return {
        id: `att:${String(r.id ?? '')}`,
        summary: `حضور و غیاب — ${kind}${dist !== null ? ` (${Math.round(dist)} متر از نقطه)` : ''}`,
        type: 'attendance',
        locationId: String(r.locationId ?? ''),
        staffName: String(r.staffName ?? ''),
        createdAt: atIso,
        lat: r.lat === null || r.lat === undefined ? null : Number(r.lat),
        lng: r.lng === null || r.lng === undefined ? null : Number(r.lng),
        accuracy: r.accuracy === null || r.accuracy === undefined ? null : Number(r.accuracy),
        distanceFromCenter: dist,
        insideFlag: r.inside === null || r.inside === undefined ? null : Boolean(r.inside),
        exceptionReason: r.inside === false || r.inside === 0 ? 'خارج از محدودهٔ نقطهٔ حضور' : (String(r.status ?? '') === 'flagged' ? 'رویداد مشکوک حضور' : null),
      };
    });
    const outsideRows = [...auditOutside, ...attOutside].sort((a, b) => (Date.parse(b.createdAt) || 0) - (Date.parse(a.createdAt) || 0));
    const pointRows = [
      ...pts.rows.map(r => ({ lat: Number(r.lat), lng: Number(r.lng), type: String(r.type ?? ''), locationId: String(r.locationId ?? ''), n: Number(r.n) })),
      ...attPts.rows.map(r => ({ lat: Number(r.lat), lng: Number(r.lng), type: 'attendance', locationId: String(r.locationId ?? ''), n: Number(r.n) })),
    ];

    return {
      from,
      to,
      points: pointRows,
      outside: outsideRows,
      fences,
      total: pointRows.reduce((s, r) => s + r.n, 0),
    };
  });

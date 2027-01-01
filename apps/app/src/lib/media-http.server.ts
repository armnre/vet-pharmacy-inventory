/**
 * D5 — authenticated media streaming for attendance proofs and consumption videos.
 *
 *   GET/HEAD /api/media/proof/<eventId>  → the photo/video proof of one attendance event
 *   GET/HEAD /api/media/video/<usageId>  → the video of one consumption record
 *
 * The session token travels in `Authorization: Bearer <token>` (never in the URL, so it does not end up in
 * access logs). Access rules match the screens that show the media: proofs need attendance.view / attendance.manage
 * and access to the event's location; videos need access to the usage's location. Responses are private and
 * uncached, support a single `Range: bytes=…` (206 / 416) and answer HEAD with headers only. The storage driver
 * (file on disk or legacy data URL in the row) is hidden behind readMedia().
 */
import { ZiteError } from 'zitejs/start';
import { zite } from 'zitejs/db';
import { requireStaff } from './auth.server';
import { readMedia } from './media.server';

const PROOF_PERMS = ['attendance.view', 'attendance.manage'] as const;

type MediaPayload = { bytes: Buffer; mimeType: string; mediaKind: 'photo' | 'video'; createdAt: string | null; durationSec: number | null };

function isoOf(v: unknown): string | null {
  if (v == null) return null;
  if (v instanceof Date) return v.toISOString();
  const t = Date.parse(String(v));
  return Number.isFinite(t) ? new Date(t).toISOString() : String(v);
}

function bearerToken(request: Request): string {
  const m = /^Bearer\s+(\S+)\s*$/i.exec(request.headers.get('authorization') ?? '');
  return m ? m[1] : '';
}

function jsonError(status: number, message: string, extra: Record<string, string> = {}): Response {
  return new Response(JSON.stringify({ message }), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff', ...extra },
  });
}

async function loadProof(eventId: string, token: string): Promise<MediaPayload> {
  const { staff, allowed } = await requireStaff(token);
  if (!PROOF_PERMS.some(p => staff.permissions.includes(p))) throw new ZiteError('FORBIDDEN', `نقش «${staff.roleTitle}» به این عملیات دسترسی ندارد`);
  const ev = await zite.attendanceEvents.findOne({ id: eventId });
  if (!ev) throw new ZiteError('NOT_FOUND', 'رویداد حضور پیدا نشد');
  if (!allowed.some(l => l.id === ev.locationId)) throw new ZiteError('FORBIDDEN', 'به این محل دسترسی ندارید');
  const rows = (await zite.attendanceProofs.findAll({ filters: { eventId: ev.id }, limit: 5 })).records;
  const p = rows[0];
  const stored = p && !p.purgedAt ? await readMedia(p) : null;
  if (!p || !stored) throw new ZiteError('NOT_FOUND', 'عکس یا فیلم این رویداد پیدا نشد یا پس از مدت نگهداری پاک شده است');
  return {
    bytes: stored.bytes,
    mimeType: p.mimeType || stored.mimeType,
    mediaKind: p.kind === 'video' ? 'video' : 'photo',
    createdAt: isoOf(p.createdAt),
    durationSec: p.durationSec != null ? Number(p.durationSec) : null,
  };
}

async function loadVideo(usageId: string, token: string): Promise<MediaPayload> {
  const { allowed } = await requireStaff(token);
  const u = await zite.usages.findOne({ id: usageId });
  if (!u || !allowed.some(l => l.id === u.locationId)) throw new ZiteError('NOT_FOUND', 'فیلم پیدا نشد');
  const v = await zite.usageVideos.findOne({ filters: { usageId: u.id } });
  const stored = v && !v.purgedAt ? await readMedia(v) : null;
  if (!v || !stored) throw new ZiteError('NOT_FOUND', 'فیلم پیدا نشد یا پس از مدت نگهداری پاک شده');
  return {
    bytes: stored.bytes,
    mimeType: v.mimeType || stored.mimeType,
    mediaKind: 'video',
    createdAt: isoOf(v.createdAt),
    durationSec: v.durationSec != null ? Number(v.durationSec) : null,
  };
}

/** Parses a single `Range: bytes=…` header; null = serve everything, 'invalid' = 416. */
export function parseMediaRange(header: string | null, total: number): { start: number; end: number } | 'invalid' | null {
  if (!header) return null;
  const m = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!m || (!m[1] && !m[2])) return 'invalid';
  if (!m[1]) {
    const suffix = Number(m[2]);
    if (!Number.isSafeInteger(suffix) || suffix <= 0 || total === 0) return 'invalid';
    return { start: Math.max(0, total - suffix), end: total - 1 };
  }
  const start = Number(m[1]);
  if (!Number.isSafeInteger(start) || start < 0 || start >= total) return 'invalid';
  if (!m[2]) return { start, end: total - 1 };
  const end = Number(m[2]);
  if (!Number.isSafeInteger(end) || end < start) return 'invalid';
  return { start, end: Math.min(end, total - 1) };
}

function mediaResponse(p: MediaPayload, request: Request): Response {
  const total = p.bytes.length;
  const range = parseMediaRange(request.headers.get('range'), total);
  const headers: Record<string, string> = {
    'content-type': p.mimeType,
    'accept-ranges': 'bytes',
    'cache-control': 'private, no-store',
    'x-content-type-options': 'nosniff',
    'content-disposition': 'inline',
    'x-media-kind': p.mediaKind,
  };
  if (p.createdAt) headers['x-media-created-at'] = p.createdAt;
  if (p.durationSec != null) headers['x-media-duration-sec'] = String(p.durationSec);
  if (range === 'invalid') {
    return new Response(JSON.stringify({ message: 'بازهٔ درخواستی خارج از حجم فایل است' }), {
      status: 416,
      headers: { ...headers, 'content-type': 'application/json; charset=utf-8', 'content-range': `bytes */${total}` },
    });
  }
  const head = request.method === 'HEAD';
  if (!range) {
    return new Response(head ? null : new Uint8Array(p.bytes), { status: 200, headers: { ...headers, 'content-length': String(total) } });
  }
  const length = range.end - range.start + 1;
  return new Response(head ? null : new Uint8Array(p.bytes.subarray(range.start, range.end + 1)), {
    status: 206,
    headers: { ...headers, 'content-length': String(length), 'content-range': `bytes ${range.start}-${range.end}/${total}` },
  });
}

export async function handleMediaHttp(kind: string, refId: string, request: Request): Promise<Response> {
  if (request.method !== 'GET' && request.method !== 'HEAD') return jsonError(405, 'این مسیر فقط GET و HEAD را می‌پذیرد', { allow: 'GET, HEAD' });
  try {
    const token = bearerToken(request);
    if (!token) throw new ZiteError('UNAUTHORIZED', 'نشست شما منقضی شده؛ دوباره وارد شوید');
    const id = (refId ?? '').trim();
    if (!id) throw new ZiteError('NOT_FOUND', 'رسانه پیدا نشد');
    let payload: MediaPayload;
    if (kind === 'proof') payload = await loadProof(id, token);
    else if (kind === 'video') payload = await loadVideo(id, token);
    else throw new ZiteError('NOT_FOUND', 'نوع رسانه ناشناخته است');
    return mediaResponse(payload, request);
  } catch (e) {
    if (e instanceof ZiteError) return jsonError(e.status, e.message);
    console.error('media request failed:', e instanceof Error ? e.message : e);
    return jsonError(500, 'خطای داخلی سرور');
  }
}

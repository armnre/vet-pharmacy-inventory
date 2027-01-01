/**
 * Browser-side helpers for attendance scanning: anonymous device id, offline queue (IndexedDB with a
 * localStorage fallback), high-accuracy position capture and the scan → resolve → check → queue flow.
 * The server stays authoritative for time, geofence, duplicates and flags.
 */
import { parseAttendancePayload } from './attendance';
import { checkAttendance, resolveAttendanceCode } from './attendance.functions';

export type ScanOutcome = Awaited<ReturnType<typeof checkAttendance>>;
export type RunOutcome =
  | { kind: 'done'; result: ScanOutcome }
  | { kind: 'rejected'; message: string }
  | { kind: 'queued'; message: string }
  | { kind: 'error'; message: string };

export type ProofPayload = { kind: 'photo' | 'video'; data: string; durationSec?: number };

export type QueueItem = {
  id: string;
  code: string;
  t?: string;
  lat: number | null;
  lng: number | null;
  accuracy: number | null;
  clientAt: string;
  deviceId: string;
  queuedAt: string;
  proof?: ProofPayload;
};

const DEVICE_KEY = 'vet_device_id';
const CONSENT_KEY = 'vet_att_consent_v1';
const QUEUE_FALLBACK_KEY = 'vet_att_offline_queue';
const DB_NAME = 'vet_attendance';
const STORE = 'queue';

function uuid(): string {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  } catch {
    /* fall through to the non-crypto id */
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}-${Math.random().toString(36).slice(2, 12)}`;
}

export const newClientEventId = uuid;

/** Random per-browser id stored once; the server hashes it and flags new/shared devices. */
export function getDeviceId(): string {
  try {
    const cur = localStorage.getItem(DEVICE_KEY);
    if (cur && cur.length >= 8) return cur;
    const id = uuid();
    localStorage.setItem(DEVICE_KEY, id);
    return id;
  } catch {
    return 'device-unavailable';
  }
}

export function hasAttConsent(): boolean {
  try {
    return localStorage.getItem(CONSENT_KEY) === '1';
  } catch {
    return true;
  }
}

export function saveAttConsent(): void {
  try {
    localStorage.setItem(CONSENT_KEY, '1');
  } catch {
    /* storage unavailable: consent is asked again next time */
  }
}

// ----------------------------------------------------------------------------------------------- offline queue

function openDb(): Promise<IDBDatabase | null> {
  return new Promise(resolve => {
    try {
      if (typeof indexedDB === 'undefined') return resolve(null);
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE, { keyPath: 'id' });
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

function reqP<T>(r: IDBRequest<T>): Promise<T> {
  return new Promise((res, rej) => {
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}

function txDone(t: IDBTransaction): Promise<void> {
  return new Promise((res, rej) => {
    t.oncomplete = () => res();
    t.onerror = () => rej(t.error);
    t.onabort = () => rej(t.error);
  });
}

async function idbAll(): Promise<QueueItem[] | null> {
  const db = await openDb();
  if (!db) return null;
  try {
    const t = db.transaction(STORE, 'readonly');
    return (await reqP(t.objectStore(STORE).getAll())) as QueueItem[];
  } catch {
    return null;
  }
}

async function idbPut(item: QueueItem): Promise<boolean> {
  const db = await openDb();
  if (!db) return false;
  try {
    const t = db.transaction(STORE, 'readwrite');
    t.objectStore(STORE).put(item);
    await txDone(t);
    return true;
  } catch {
    return false;
  }
}

async function idbDelete(id: string): Promise<void> {
  const db = await openDb();
  if (!db) return;
  try {
    const t = db.transaction(STORE, 'readwrite');
    t.objectStore(STORE).delete(id);
    await txDone(t);
  } catch {
    /* ignore: the fallback list below is tried anyway */
  }
}

function lsAll(): QueueItem[] {
  try {
    const a = JSON.parse(localStorage.getItem(QUEUE_FALLBACK_KEY) || '[]');
    return Array.isArray(a) ? (a as QueueItem[]) : [];
  } catch {
    return [];
  }
}

function lsSave(items: QueueItem[]): void {
  try {
    localStorage.setItem(QUEUE_FALLBACK_KEY, JSON.stringify(items));
  } catch {
    /* storage full or unavailable */
  }
}

export async function queueAdd(item: QueueItem): Promise<void> {
  if (await idbPut(item)) return;
  lsSave([...lsAll(), item]);
}

/** Oldest scan first (FIFO), so in/out pairs stay in order. */
export async function queueAll(): Promise<QueueItem[]> {
  const items = (await idbAll()) ?? lsAll();
  return items.slice().sort((a, b) => a.queuedAt.localeCompare(b.queuedAt) || a.clientAt.localeCompare(b.clientAt));
}

export async function queueRemove(id: string): Promise<void> {
  await idbDelete(id);
  const cur = lsAll();
  if (cur.some(i => i.id === id)) lsSave(cur.filter(i => i.id !== id));
}

export async function queueCount(): Promise<number> {
  return (await queueAll()).length;
}

// ----------------------------------------------------------------------------------------------- position

export type PositionFix = { lat: number | null; lng: number | null; accuracy: number | null };

const NO_FIX: PositionFix = { lat: null, lng: null, accuracy: null };

/**
 * Asks for one high-accuracy fix (~12s timeout). When the fix is coarser than `maxAccuracyM`,
 * watches for a better one for a few seconds and returns the best fix seen. Never rejects:
 * no permission / no GPS resolves to a null fix, which the server records as «بدون موقعیت».
 */
export function capturePosition(opts: { maxAccuracyM?: number; timeoutMs?: number; improveMs?: number } = {}): Promise<PositionFix> {
  const maxAccuracyM = opts.maxAccuracyM ?? 100;
  const timeoutMs = opts.timeoutMs ?? 12_000;
  const improveMs = opts.improveMs ?? 10_000;
  return new Promise(resolve => {
    const geo = typeof navigator !== 'undefined' ? navigator.geolocation : undefined;
    if (!geo || typeof geo.getCurrentPosition !== 'function') return resolve(NO_FIX);
    let finished = false;
    let watchId: number | null = null;
    let guard: ReturnType<typeof setTimeout> | null = null;
    let best: PositionFix | null = null;
    const done = () => {
      if (finished) return;
      finished = true;
      if (watchId != null) {
        try {
          geo.clearWatch(watchId);
        } catch {
          /* ignore */
        }
      }
      if (guard) clearTimeout(guard);
      resolve(best ?? NO_FIX);
    };
    const take = (p: GeolocationPosition): PositionFix => {
      const acc = Number(p.coords.accuracy);
      const fix: PositionFix = { lat: p.coords.latitude, lng: p.coords.longitude, accuracy: Number.isFinite(acc) ? acc : null };
      if (!best || (fix.accuracy ?? Infinity) < (best.accuracy ?? Infinity)) best = fix;
      return fix;
    };
    const good = (fix: PositionFix) => fix.accuracy != null && fix.accuracy <= maxAccuracyM;
    guard = setTimeout(done, timeoutMs + improveMs);
    try {
      geo.getCurrentPosition(
        p => {
          if (finished) return;
          const fix = take(p);
          if (good(fix) || typeof geo.watchPosition !== 'function') return done();
          // First fix is too coarse: watch for a sharper one for a few seconds.
          let wTimer: ReturnType<typeof setTimeout> | null = null;
          const finishWatch = () => {
            if (wTimer) clearTimeout(wTimer);
            done();
          };
          wTimer = setTimeout(finishWatch, improveMs);
          try {
            watchId = geo.watchPosition(
              q => {
                if (finished) return;
                const f = take(q);
                if (good(f)) finishWatch();
              },
              () => finishWatch(),
              { enableHighAccuracy: true, timeout: improveMs, maximumAge: 0 },
            );
          } catch {
            finishWatch();
          }
        },
        () => done(),
        { enableHighAccuracy: true, timeout: timeoutMs, maximumAge: 30_000 },
      );
    } catch {
      done();
    }
  });
}

// ----------------------------------------------------------------------------------------------- scan flow

const NET_RE = /failed to fetch|networkerror|network error|load failed|fetch failed|timeout|timed out|abort|bad gateway|gateway timeout|service unavailable|\b50[234]\b/i;
const RATE_RE = /بیش از حد مجاز|RATE_LIMITED|کمی صبر کنید/;

/** A transport failure or a rate limit may succeed later, so the queued scan is kept. */
export function isTransientError(msg: string): boolean {
  return NET_RE.test(msg) || RATE_RE.test(msg);
}

function msgOf(e: unknown): string {
  const m = (e as { message?: unknown })?.message;
  return typeof m === 'string' && m.trim() ? m : 'خطای نامشخص رخ داد؛ دوباره تلاش کنید';
}

export function isOffline(): boolean {
  return typeof navigator !== 'undefined' && navigator.onLine === false;
}

const QUEUED_MSG = 'ارتباط با سرور برقرار نشد؛ اسکن ذخیره شد و به‌محض وصل‌شدن اینترنت خودکار ارسال می‌شود.';

async function enqueueScan(opts: { id?: string; code: string; t?: string; maxAccuracyM: number; fix?: PositionFix; clientAt?: string; proof?: ProofPayload }): Promise<void> {
  const fix = opts.fix ?? (await capturePosition({ maxAccuracyM: opts.maxAccuracyM }));
  const now = new Date().toISOString();
  await queueAdd({
    id: opts.id ?? newClientEventId(),
    code: opts.code,
    t: opts.t || undefined,
    lat: fix.lat,
    lng: fix.lng,
    accuracy: fix.accuracy,
    clientAt: opts.clientAt ?? now,
    deviceId: getDeviceId(),
    queuedAt: now,
    ...(opts.proof ? { proof: opts.proof } : {}),
  });
}

export type PreparedScan =
  | {
      kind: 'ready';
      code: string;
      t?: string;
      point: { id: string; name: string; locationId: string; locationName: string; mode: string; direction: string };
      settings: { enforce: boolean; maxAccuracyM: number; minIntervalSec: number; proofRequired: boolean };
    }
  | { kind: 'queued'; message: string }
  | { kind: 'error'; message: string };

/**
 * First half of a scan: validates the payload and asks the server for the point settings (so the UI
 * knows whether a photo/video proof is required before the position is captured).
 */
export async function prepareAttendanceScan(token: string, opts: { raw: string; t?: string }): Promise<PreparedScan> {
  const parsed = parseAttendancePayload(opts.raw);
  if (!parsed) return { kind: 'error', message: 'کد QR حضور معتبر نیست' };
  const code = parsed.code;
  const t = opts.t ?? parsed.token;
  if (isOffline()) {
    await enqueueScan({ code, t, maxAccuracyM: 100 });
    return { kind: 'queued', message: QUEUED_MSG };
  }
  try {
    const info = await resolveAttendanceCode({ data: { token, code, t } });
    return { kind: 'ready', code, t, point: info.point, settings: info.settings };
  } catch (e) {
    const m = msgOf(e);
    if (isTransientError(m)) {
      await enqueueScan({ code, t, maxAccuracyM: 100 });
      return { kind: 'queued', message: QUEUED_MSG };
    }
    return { kind: 'error', message: m };
  }
}

/**
 * One scan: validate the payload, ask the server for the point settings, capture the position,
 * and send the scan (with the optional photo/video proof). Without a connection (or when it drops)
 * the scan goes to the offline queue and is sent later inside the late-sync window.
 */
export async function runAttendanceCheck(token: string, opts: { raw: string; t?: string; proof?: ProofPayload }): Promise<RunOutcome> {
  const parsed = parseAttendancePayload(opts.raw);
  if (!parsed) return { kind: 'error', message: 'کد QR حضور معتبر نیست' };
  const code = parsed.code;
  const t = opts.t ?? parsed.token;
  if (isOffline()) {
    await enqueueScan({ code, t, maxAccuracyM: 100, proof: opts.proof });
    return { kind: 'queued', message: QUEUED_MSG };
  }
  let settings = { enforce: true, maxAccuracyM: 100, minIntervalSec: 60 };
  try {
    const info = await resolveAttendanceCode({ data: { token, code, t } });
    settings = info.settings;
  } catch (e) {
    const m = msgOf(e);
    if (isTransientError(m)) {
      await enqueueScan({ code, t, maxAccuracyM: 100, proof: opts.proof });
      return { kind: 'queued', message: QUEUED_MSG };
    }
    return { kind: 'error', message: m };
  }
  const fix = await capturePosition({ maxAccuracyM: settings.maxAccuracyM });
  const clientEventId = newClientEventId();
  const clientAt = new Date().toISOString();
  const deviceId = getDeviceId();
  try {
    const result = await checkAttendance({ data: { token, code, t, lat: fix.lat, lng: fix.lng, accuracy: fix.accuracy, clientAt, clientEventId, deviceId, ...(opts.proof ? { proof: opts.proof } : {}) } });
    return { kind: 'done', result };
  } catch (e) {
    const m = msgOf(e);
    if (isTransientError(m)) {
      // Keep the same clientEventId so a retry (even if the first request landed) is idempotent.
      await enqueueScan({ id: clientEventId, code, t, maxAccuracyM: settings.maxAccuracyM, fix, clientAt, proof: opts.proof });
      return { kind: 'queued', message: QUEUED_MSG };
    }
    return { kind: 'rejected', message: m };
  }
}

/** Sends queued scans oldest first. Transport/rate-limit errors stop the run and keep the rest. */
export async function syncAttendanceQueue(token: string): Promise<{ synced: number; dropped: number; remaining: number; messages: string[] }> {
  const items = await queueAll();
  let synced = 0;
  let dropped = 0;
  const messages: string[] = [];
  if (!items.length) return { synced, dropped, remaining: 0, messages };
  if (isOffline()) return { synced, dropped, remaining: items.length, messages };
  for (const it of items) {
    try {
      await checkAttendance({ data: { token, code: it.code, t: it.t, lat: it.lat, lng: it.lng, accuracy: it.accuracy, clientAt: it.clientAt, clientEventId: it.id, deviceId: it.deviceId, ...(it.proof ? { proof: it.proof } : {}) } });
      await queueRemove(it.id);
      synced++;
    } catch (e) {
      const m = msgOf(e);
      if (isTransientError(m)) break;
      await queueRemove(it.id);
      dropped++;
      messages.push(m);
    }
  }
  return { synced, dropped, remaining: await queueCount(), messages };
}

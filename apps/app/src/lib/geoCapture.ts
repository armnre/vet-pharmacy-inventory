/**
 * Browser-side position capture for operations (Phase A).
 * The position is taken at the moment the operation is submitted — never tracked in the background.
 */
import type { GeoInput } from './geo';

const NOTICE_KEY = 'vet_geo_notice_seen';

/** First-request privacy notice: shown once per device, before the browser prompt. */
export const geoNoticeSeen = () => {
  try {
    return localStorage.getItem(NOTICE_KEY) === '1';
  } catch {
    return false;
  }
};
export const markGeoNotice = () => {
  try {
    localStorage.setItem(NOTICE_KEY, '1');
  } catch {
    /* private mode */
  }
};

export type GeoAttempt = { ok: true; geo: GeoInput } | { ok: false; error: 'denied' | 'unavailable' | 'timeout' };

/** One high-accuracy fix, with a hard timeout. HTTPS (or localhost) is required by browsers. */
export function getPosition(timeoutMs = 10_000): Promise<GeoAttempt> {
  return new Promise(resolve => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      resolve({ ok: false, error: 'unavailable' });
      return;
    }
    navigator.geolocation.getCurrentPosition(
      pos =>
        resolve({
          ok: true,
          geo: {
            lat: pos.coords.latitude,
            lng: pos.coords.longitude,
            accuracy: typeof pos.coords.accuracy === 'number' ? pos.coords.accuracy : null,
            at: new Date(pos.timestamp).toISOString(),
          },
        }),
      err =>
        resolve({
          ok: false,
          error: err.code === err.PERMISSION_DENIED ? 'denied' : err.code === err.TIMEOUT ? 'timeout' : 'unavailable',
        }),
      { enableHighAccuracy: true, timeout: timeoutMs, maximumAge: 0 },
    );
  });
}

/** Persian message for a failed fix — shown before the server is even asked. */
export function geoErrorText(e: 'denied' | 'unavailable' | 'timeout'): string {
  if (e === 'denied') return 'اجازهٔ دسترسی به موقعیت مکانی رد شد. برای ثبت عملیات داخل محدوده، اجازهٔ موقعیت را از مرورگر بپذیرید.';
  if (e === 'timeout') return 'دریافت موقعیت مکانی بیش از حد طول کشید؛ در فضای باز دوباره تلاش کنید.';
  return 'موقعیت مکانی در دسترس نیست (GPS خاموش است یا مرورگر از آن پشتیبانی نمی‌کند).';
}

/**
 * B10/B11 — QR codes that can't be guessed or forged.
 * - Package QR: "PK-<publicId>" — publicId is 16 random characters (80 bits); "P-123" is display only.
 * - Box / older package labels: "BOX-9.K7QX2M4A" — HMAC-signed.
 * - Batch QR: "B-<batch record id>.<sig>" — based on the batch's unique id, not its lot number.
 * - Typed by hand: "P-123-K7QX" — serial plus the 4-character control code printed on the label.
 * Unsigned bare codes ("P-123", "123") are refused when QR_REQUIRE_SIGNED=true (the production default).
 * A code with a wrong signature or control code is always refused.
 */
import { ZiteError } from 'zitejs/start';
import { getSettings } from './settings.server';

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const DEV_SECRET = 'insecure-dev-qr-secret-change-me';

function secret() {
  const key = process.env.QR_SECRET || process.env.ZITE_QR_SECRET;
  if (!key) console.warn('QR_SECRET is not set: QR labels are signed with an insecure development key');
  return key || DEV_SECRET;
}
export const requireSigned = () => (process.env.QR_REQUIRE_SIGNED || process.env.ZITE_QR_REQUIRE_SIGNED) === 'true';

async function mac(code: string, key = secret()): Promise<string> {
  const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(key), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', k, new TextEncoder().encode(code.toUpperCase())));
  return Array.from(sig.slice(0, 8), b => ALPHABET[b % 32]).join('');
}

/** 16 random characters from a 32-letter alphabet (80 bits). */
export function newPublicId() {
  const b = crypto.getRandomValues(new Uint8Array(16));
  return Array.from(b, x => ALPHABET[x % 32]).join('');
}

/** "BOX-9" → "BOX-9.K7QX2M4A" */
export async function signCode(code: string, key?: string) {
  return `${code}.${await mac(code, key)}`;
}

/** Control code a person types after the serial: "P-123" → "K7QX". */
export async function controlOf(code: string, key?: string) {
  return (await mac(code, key)).slice(0, 4);
}

/** Origin used for link-style QR codes; empty when PUBLIC_BASE_URL is unset or not an http(s) origin. */
export function publicBaseUrl() {
  const raw = (process.env.PUBLIC_BASE_URL || '').trim().replace(/\/+$/, '');
  return /^https?:\/\/[^/\s]+$/i.test(raw) ? raw : '';
}

/**
 * A5 — what gets printed inside a QR code: the short code by default, or `<PUBLIC_BASE_URL>/q/<code>`
 * when the admin turned «QR به‌صورت لینک» on. The encoded code itself is unchanged, so both forms verify.
 */
export async function qrPayload(code: string): Promise<string> {
  const st = await getSettings().catch(() => undefined);
  const base = publicBaseUrl();
  return st?.qrAsLink && base ? `${base}/q/${encodeURIComponent(code)}` : code;
}

/** Extracts the code from a link-style QR payload (`https://host/q/<code>`); anything else is returned as typed. */
export function unwrapQrPayload(raw: string): string {
  const v = raw.trim();
  const m = v.match(/^https?:\/\/[^/\s]+\/q\/([^?#\s/]+)\/?(?:[?#]\S*)?$/i);
  if (!m) return v;
  try {
    return decodeURIComponent(m[1]).trim();
  } catch {
    return m[1];
  }
}

/**
 * Checks a scanned or typed code and returns it without its signature.
 * Case of the code itself is kept (batch ids are case-sensitive); prefixes are matched case-insensitively.
 */
export async function verifyCode(raw: string, key?: string): Promise<string> {
  const v = unwrapQrPayload(raw);
  if (/^PK-[A-Z2-9]{16}$/i.test(v)) return v.toUpperCase();
  const dot = v.lastIndexOf('.');
  if (dot > 0) {
    const code = v.slice(0, dot);
    if (v.slice(dot + 1).toUpperCase() !== (await mac(code, key))) throw new ZiteError('BAD_REQUEST', 'برچسب QR معتبر نیست (احتمال جعل)');
    return /^B-/i.test(code) ? `B-${code.slice(2)}` : code.toUpperCase();
  }
  const manual = v.toUpperCase().match(/^((?:P|BOX)-\d+)-([A-Z2-9]{4})$/);
  if (manual) {
    if (manual[2] !== (await controlOf(manual[1], key))) throw new ZiteError('BAD_REQUEST', 'کد کنترلی با سریال نمی‌خواند');
    return manual[1];
  }
  if (requireSigned()) throw new ZiteError('BAD_REQUEST', 'کد را اسکن کنید، یا سریال را همراه کد کنترلی برچسب بنویسید (مثل P-123-K7QX)');
  return v.toUpperCase();
}

/**
 * B10/B11 — QR codes carry an HMAC so labels can't be forged by guessing the next serial.
 * Printed code: "P-123.K7QX2M4A" (package), "BOX-9.…" (box), "B-LOT42.…" (batch).
 * The secret is QR_SECRET (standalone) or ZITE_QR_SECRET (Zite platform).
 * A code typed by hand without the suffix is accepted unless QR_REQUIRE_SIGNED=true;
 * a code WITH a wrong suffix is always rejected as forged.
 */
import { ZiteError } from 'zitejs/start';

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const DEV_SECRET = 'insecure-dev-qr-secret-change-me';

function secret() {
  const key = process.env.QR_SECRET || process.env.ZITE_QR_SECRET;
  if (!key) console.warn('QR_SECRET is not set: QR labels are signed with an insecure development key');
  return key || DEV_SECRET;
}
const requireSigned = () => (process.env.QR_REQUIRE_SIGNED || process.env.ZITE_QR_REQUIRE_SIGNED) === 'true';

async function mac(code: string, key = secret()): Promise<string> {
  const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(key), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', k, new TextEncoder().encode(code.toUpperCase())));
  return Array.from(sig.slice(0, 8), b => ALPHABET[b % 32]).join('');
}

/** "P-123" → "P-123.K7QX2M4A" */
export async function signCode(code: string, key?: string) {
  return `${code}.${await mac(code, key)}`;
}

/** Splits off and checks the signature; returns the bare code ("P-123"). */
export async function verifyCode(raw: string, key?: string): Promise<string> {
  const v = raw.trim().toUpperCase();
  const dot = v.lastIndexOf('.');
  if (dot < 0) {
    if (requireSigned()) throw new ZiteError('BAD_REQUEST', 'این کد امضا ندارد؛ برچسب را اسکن کنید');
    return v;
  }
  const code = v.slice(0, dot);
  if (v.slice(dot + 1) !== (await mac(code, key))) throw new ZiteError('BAD_REQUEST', 'برچسب QR معتبر نیست (احتمال جعل)');
  return code;
}

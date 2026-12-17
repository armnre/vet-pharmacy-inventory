// PBKDF2-SHA256 password hashing with Web Crypto.
// New hashes use 600,000 iterations (OWASP 2023). Hashes made with 100,000 still verify and are
// upgraded on the next successful sign-in (see needsRehash).
// Cloudflare Workers (the Zite platform build) caps PBKDF2 at 100,000 iterations; there we fall back to it.
export const ITER = 600_000;
const LEGACY_ITER = 100_000;
const b64 = (b: ArrayBuffer | Uint8Array) => btoa(String.fromCharCode(...new Uint8Array(b)));
const unb64 = (s: string) => Uint8Array.from(atob(s), c => c.charCodeAt(0));

async function derive(password: string, salt: Uint8Array, iter: number) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
  return crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: salt as BufferSource, iterations: iter }, key, 256);
}

/** Iterations this runtime can use for new hashes (600k on Node, 100k where the runtime refuses more). */
async function targetIter(salt: Uint8Array, password: string) {
  try {
    return { iter: ITER, bits: await derive(password, salt, ITER) };
  } catch {
    return { iter: LEGACY_ITER, bits: await derive(password, salt, LEGACY_ITER) };
  }
}

export async function hashPassword(password: string) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const { iter, bits } = await targetIter(salt, password);
  return `pbkdf2$${iter}$${b64(salt)}$${b64(bits)}`;
}

export async function verifyPassword(password: string, stored: string) {
  const [alg, iter, salt, hash] = stored.split('$');
  if (alg !== 'pbkdf2' || !salt || !hash) return false;
  const got = new Uint8Array(await derive(password, unb64(salt), Number(iter)));
  const want = unb64(hash);
  if (got.length !== want.length) return false;
  let diff = 0;
  for (let i = 0; i < got.length; i++) diff |= got[i] ^ want[i];
  return diff === 0;
}

/** True when a stored hash uses fewer iterations than new hashes would. */
export function needsRehash(stored: string) {
  return Number(stored.split('$')[1] ?? 0) < ITER;
}

/** A fixed hash with the current cost, verified when the user doesn't exist so the response takes as long. */
let dummy: Promise<string> | undefined;
export function dummyHash() {
  dummy ??= hashPassword('not-a-real-password-' + Math.random());
  return dummy;
}

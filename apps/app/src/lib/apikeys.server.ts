import { zite } from 'zitejs/db';
import { sha256 } from './crypto.server';

export const API_SCOPES = ['stock:read', 'items:read', 'purchases:read'] as const;
export type ApiScope = (typeof API_SCOPES)[number];

const json = (status: number, error: string) => Response.json({ error }, { status, headers: { 'cache-control': 'no-store' } });

/** Checks `Authorization: Bearer vp_…` against the hashed keys; returns a Response to send back when refused. */
export async function requireApiKey(request: Request, scope: ApiScope): Promise<Response | null> {
  const raw = request.headers.get('authorization')?.match(/^Bearer\s+(vp_[a-f0-9]{40})$/i)?.[1];
  if (!raw) return json(401, 'missing or malformed API key');
  const key = await zite.apiKeys.findOne({ filters: { keyHash: await sha256(raw) } });
  if (!key || key.active === false) return json(401, 'invalid API key');
  const scopes = (key.scopes ?? '').split(',');
  if (!scopes.includes(scope)) return json(403, `key lacks scope ${scope}`);
  await zite.apiKeys.update({ id: key.id, record: { lastUsedAt: new Date().toISOString() } });
  return null;
}

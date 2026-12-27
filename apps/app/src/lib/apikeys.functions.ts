import { z } from 'zod';
import { publicFn } from 'zitejs/start';
import { zite } from 'zitejs/db';
import { requireStaff } from './auth.server';
import { logEvent } from './inventory.server';
import { sha256 } from './crypto.server';
import { API_SCOPES } from './apikeys.server';

const tok = z.object({ token: z.string() });

export const listApiKeys = publicFn({ method: 'GET', description: 'Lists API keys (never the key itself)' })
  .validator(tok)
  .handler(async ({ data }) => {
    await requireStaff(data.token, { roles: ['admin'] });
    const { records } = await zite.apiKeys.findAll({ sort: [{ field: 'createdAt', direction: 'desc' }], limit: 200 });
    return records.map(k => ({ id: k.id, name: k.name ?? '', prefix: k.prefix ?? '', scopes: (k.scopes ?? '').split(',').filter(Boolean), active: k.active !== false, lastUsedAt: k.lastUsedAt ?? '', createdAt: k.createdAt ?? '' }));
  });

export const createApiKey = publicFn({ method: 'POST', description: 'Creates an API key and shows it once' })
  .validator(tok.extend({ name: z.string().trim().min(2).max(80), scopes: z.array(z.enum(API_SCOPES)).min(1) }))
  .handler(async ({ data }) => {
    const { staff } = await requireStaff(data.token, { perm: 'api-keys-manage', roles: ['admin'] });
    const bytes = crypto.getRandomValues(new Uint8Array(20));
    const key = 'vp_' + [...bytes].map(b => b.toString(16).padStart(2, '0')).join('');
    await zite.apiKeys.create({ record: { name: data.name, prefix: key.slice(0, 10), keyHash: await sha256(key), scopes: data.scopes.join(','), active: true } });
    await logEvent(staff, { type: 'admin', summary: `ساخت کلید API «${data.name}» (${data.scopes.join('، ')})` });
    return { key };
  });

export const revokeApiKey = publicFn({ method: 'POST', description: 'Revokes an API key' })
  .validator(tok.extend({ id: z.string() }))
  .handler(async ({ data }) => {
    const { staff } = await requireStaff(data.token, { perm: 'api-keys-manage', roles: ['admin'] });
    await zite.apiKeys.update({ id: data.id, record: { active: false } });
    await logEvent(staff, { type: 'admin', summary: 'ابطال کلید API' });
    return { ok: true };
  });

import { createHash, randomBytes } from 'node:crypto';
import pg from 'pg';

/**
 * Builds one session token per role straight in the database the server under test uses (DATABASE_URL),
 * so the role tests run in CI without OTP and without a hand-made E2E_TOKENS. Users are seed-style test
 * users (phones 0900000xxxx) created on first use; nothing touches real data.
 */
export type RoleKey = 'admin' | 'keeper' | 'branch' | 'viewer' | 'dynamic';
const ORDER: RoleKey[] = ['admin', 'keeper', 'branch', 'viewer', 'dynamic'];
export const TEST_PHONES = Object.fromEntries(ORDER.map((k, i) => [k, `0900000${9000 + i}`])) as Record<RoleKey, string>;

const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');

export async function seedSessions(): Promise<Record<RoleKey, string> | null> {
  if (process.env.E2E_TOKENS) return JSON.parse(process.env.E2E_TOKENS);
  if (!process.env.DATABASE_URL) return null;
  const db = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await db.connect();
  try {
    const loc = async (kind: 'central' | 'branch') => {
      const r = await db.query(`SELECT id FROM "Locations" WHERE active IS NOT FALSE AND ${kind === 'central' ? '"isCentral" = true' : `kind = 'branch'`} ORDER BY name LIMIT 1`);
      if (r.rows[0]) return r.rows[0].id as string;
      const any = await db.query('SELECT id FROM "Locations" ORDER BY name LIMIT 1');
      if (!any.rows[0]) throw new Error('No locations: run `npm run db:seed` first.');
      return any.rows[0].id as string;
    };
    const central = await loc('central');
    const branch = await loc('branch');
    let roleId = (await db.query(`SELECT id FROM "Roles" WHERE name = 'E2E نقش پویا' LIMIT 1`)).rows[0]?.id as string | undefined;
    if (!roleId) roleId = (await db.query(`INSERT INTO "Roles" (name, "baseRole", "canConsume", "canRequest", "geoRequired", active) VALUES ('E2E نقش پویا', 'branch', false, true, false, true) RETURNING id`)).rows[0].id;
    const spec: Record<RoleKey, { role: string; loc: string; custom?: string; name: string }> = {
      admin: { role: 'admin', loc: central, name: 'مدیر آزمون' },
      keeper: { role: 'keeper', loc: central, name: 'انباردار آزمون' },
      branch: { role: 'branch', loc: branch, name: 'کاربر شعبه آزمون' },
      viewer: { role: 'viewer', loc: central, name: 'ناظر آزمون' },
      dynamic: { role: 'branch', loc: branch, custom: roleId, name: 'نقش پویای آزمون' },
    };
    const out = {} as Record<RoleKey, string>;
    for (const key of ORDER) {
      const s = spec[key];
      const phone = TEST_PHONES[key];
      let id = (await db.query('SELECT id FROM "Staff" WHERE phone = $1', [phone])).rows[0]?.id as string | undefined;
      if (!id) id = (await db.query('INSERT INTO "Staff" (name, phone, role, "locationIds", active, "customRoleId") VALUES ($1,$2,$3,$4,true,$5) RETURNING id', [s.name, phone, s.role, JSON.stringify([s.loc]), s.custom ?? null])).rows[0].id;
      const token = randomBytes(24).toString('hex');
      await db.query('INSERT INTO "Sessions" (token, "staffId", "expiresAt") VALUES ($1,$2,$3)', [sha256(token), id, new Date(Date.now() + 6 * 3600_000).toISOString()]);
      out[key] = token;
    }
    return out;
  } finally {
    await db.end();
  }
}

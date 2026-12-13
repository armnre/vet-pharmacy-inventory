// Usage: ADMIN_USER=admin ADMIN_PASS='...' node scripts/create-admin.mjs
// Creates (or resets) the admin account and makes sure a central warehouse exists.
import pg from 'pg';
import { webcrypto as crypto } from 'node:crypto';
const user = (process.env.ADMIN_USER || 'admin').trim().toLowerCase();
const pass = process.env.ADMIN_PASS;
if (!pass || pass.length < 8) { console.error('ADMIN_PASS (min 8 chars) is required'); process.exit(1); }
const b64 = b => Buffer.from(b).toString('base64');
const salt = crypto.getRandomValues(new Uint8Array(16));
const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(pass), 'PBKDF2', false, ['deriveBits']);
const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 100000 }, key, 256);
const hash = `pbkdf2$100000$${b64(salt)}$${b64(bits)}`;
const c = new pg.Client({ connectionString: process.env.DATABASE_URL });
await c.connect();
const now = new Date().toISOString();
const { rows } = await c.query(`SELECT id FROM "Staff" WHERE data->>'username' = $1 LIMIT 1`, [user]);
if (rows[0]) {
  await c.query(`UPDATE "Staff" SET data = data || $2::jsonb, updated_at = now() WHERE id = $1`, [rows[0].id, JSON.stringify({ passwordHash: hash, active: true, role: 'admin' })]);
  console.log(`✔ Password reset for "${user}"`);
} else {
  await c.query(`INSERT INTO "Staff"(data) VALUES ($1::jsonb)`, [JSON.stringify({ name: 'مدیر سیستم', phone: '', role: 'admin', locationIds: '[]', active: true, username: user, passwordHash: hash, createdAt: now })]);
  console.log(`✔ Admin "${user}" created`);
}
const loc = await c.query(`SELECT 1 FROM "Locations" LIMIT 1`);
if (!loc.rows.length) {
  await c.query(`INSERT INTO "Locations"(data) VALUES ($1::jsonb)`, [JSON.stringify({ name: 'انبار مرکزی', kind: 'warehouse', isCentral: true, active: true, parentId: '', createdAt: now })]);
  console.log('✔ Central warehouse created');
}
await c.end();

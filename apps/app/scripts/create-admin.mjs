#!/usr/bin/env node
// Ported from selfhost/scripts/create-admin.mjs (main): creates the admin account
// or resets its password, and makes sure a central warehouse exists.
//   ADMIN_USERNAME=admin ADMIN_PASSWORD='...' [ADMIN_PHONE=0912...] node scripts/create-admin.mjs
import pg from 'pg';
import { webcrypto as crypto } from 'node:crypto';

const env = process.env;
const user = (env.ADMIN_USERNAME || env.ADMIN_USER || 'admin').trim().toLowerCase();
const pass = env.ADMIN_PASSWORD || env.ADMIN_PASS;
if (!env.DATABASE_URL) { console.error('DATABASE_URL is not set'); process.exit(1); }
if (!pass || pass.length < 8) { console.error('ADMIN_PASSWORD (min 8 chars) is required'); process.exit(1); }

const salt = crypto.getRandomValues(new Uint8Array(16));
const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(pass), 'PBKDF2', false, ['deriveBits']);
const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 100_000 }, key, 256);
const hash = `pbkdf2$100000$${Buffer.from(salt).toString('base64')}$${Buffer.from(bits).toString('base64')}`;

const db = new pg.Client({ connectionString: env.DATABASE_URL });
await db.connect();
try {
  let central = (await db.query('SELECT id FROM "Locations" WHERE "isCentral" = true LIMIT 1')).rows[0]?.id;
  if (!central) {
    central = (await db.query(`INSERT INTO "Locations" (name, kind, "isCentral", active) VALUES ('انبار مرکزی','warehouse',true,true) RETURNING id`)).rows[0].id;
    console.log('✔ Central warehouse created');
  }
  const found = (await db.query('SELECT id FROM "Staff" WHERE lower(username) = $1 LIMIT 1', [user])).rows[0];
  if (found) {
    await db.query('UPDATE "Staff" SET "passwordHash" = $2, active = true, role = \'admin\' WHERE id = $1', [found.id, hash]);
    console.log(`✔ Password reset for "${user}"`);
  } else {
    await db.query('INSERT INTO "Staff" (name, phone, role, "locationIds", active, username, "passwordHash") VALUES ($1,$2,\'admin\',$3,true,$4,$5)', [
      env.ADMIN_NAME || 'مدیر سیستم', env.ADMIN_PHONE || '', JSON.stringify([central]), user, hash,
    ]);
    console.log(`✔ Admin "${user}" created`);
  }
} finally {
  await db.end();
}

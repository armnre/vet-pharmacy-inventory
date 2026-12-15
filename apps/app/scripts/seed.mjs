#!/usr/bin/env node
// Creates the first admin (and, with SEED_DEMO=true, sample locations/items/demo staff).
// Safe to re-run: existing rows (matched by phone / name) are left alone.
//   ADMIN_PHONE=09121234567 ADMIN_NAME="مدیر" [ADMIN_USERNAME=admin ADMIN_PASSWORD=...] node scripts/seed.mjs
import pg from 'pg';
import { webcrypto as crypto } from 'node:crypto';

const env = process.env;
if (!env.DATABASE_URL) { console.error('DATABASE_URL is not set'); process.exit(1); }
const db = new pg.Client({ connectionString: env.DATABASE_URL });
await db.connect();

// Same format as src/lib/password.server.ts
async function hashPassword(password) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 100_000 }, key, 256);
  return `pbkdf2$100000$${Buffer.from(salt).toString('base64')}$${Buffer.from(bits).toString('base64')}`;
}
const one = async (sql, params) => (await db.query(sql, params)).rows[0];

async function location(name, kind, extra = {}) {
  const found = await one('SELECT id FROM "Locations" WHERE name = $1', [name]);
  if (found) return found.id;
  const r = await one('INSERT INTO "Locations" (name, kind, "parentId", "isCentral", active) VALUES ($1,$2,$3,$4,true) RETURNING id', [name, kind, extra.parentId ?? null, extra.isCentral ?? false]);
  console.log(`location: ${name}`);
  return r.id;
}
async function staff(name, phone, role, locationIds, username, password) {
  if (await one('SELECT id FROM "Staff" WHERE phone = $1', [phone])) return console.log(`staff exists: ${phone}`);
  await db.query('INSERT INTO "Staff" (name, phone, role, "locationIds", active, username, "passwordHash") VALUES ($1,$2,$3,$4,true,$5,$6)', [
    name, phone, role, JSON.stringify(locationIds), username ?? null, password ? await hashPassword(password) : null,
  ]);
  console.log(`staff: ${name} (${role}) ${phone}`);
}

try {
  const central = await location(env.CENTRAL_LOCATION_NAME || 'انبار مرکزی', 'warehouse', { isCentral: true });
  if (!env.ADMIN_PHONE) {
    console.error('ADMIN_PHONE is required to create the first admin (11 digits, e.g. 09121234567)');
    process.exitCode = 1;
  } else {
    if (!/^09\d{9}$/.test(env.ADMIN_PHONE)) throw new Error('ADMIN_PHONE must look like 09121234567');
    await staff(env.ADMIN_NAME || 'مدیر سیستم', env.ADMIN_PHONE, 'admin', [central], env.ADMIN_USERNAME, env.ADMIN_PASSWORD);
  }
  if (env.SEED_DEMO === 'true') {
    const fridge = await location('یخچال انبار مرکزی', 'storage', { parentId: central });
    const branch = await location('شعبه نمونه', 'branch');
    const farm = await location('مزرعه نمونه', 'farm');
    await staff('انباردار نمونه', '09120000002', 'keeper', [central, fridge]);
    await staff('کاربر شعبه نمونه', '09120000003', 'branch', [branch]);
    await staff('کاربر مزرعه نمونه', '09120000004', 'branch', [farm]);
    await staff('ناظر نمونه', '09120000005', 'viewer', []);
    for (const [name, category, unit, minStock, withdrawalDays, storage] of [
      ['آموکسی‌سیلین ۱۵٪ تزریقی', 'آنتی‌بیوتیک', 'ویال', 10, 28, 'دمای اتاق'],
      ['واکسن نیوکاسل', 'واکسن', 'ویال', 20, 0, 'یخچال ۲ تا ۸ درجه'],
      ['ایورمکتین ۱٪', 'ضدانگل', 'ویال', 5, 35, 'دمای اتاق'],
    ]) {
      if (!(await one('SELECT id FROM "Items" WHERE name = $1', [name]))) {
        await db.query('INSERT INTO "Items" (name, category, unit, "minStock", "withdrawalDays", storage, active) VALUES ($1,$2,$3,$4,$5,$6,true)', [name, category, unit, minStock, withdrawalDays, storage]);
        console.log(`item: ${name}`);
      }
    }
  }
} finally {
  await db.end();
}

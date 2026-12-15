#!/usr/bin/env node
// Copies all data from an installation made with the older `selfhost/deploy.sh`
// (tables "<Name>"(id uuid, data jsonb, created_at, updated_at)) into this app's schema.
//   OLD_DATABASE_URL=postgres://vetanbar:...@127.0.0.1:5432/vetanbar \
//   DATABASE_URL=postgres://vetpharm:...@127.0.0.1:5432/vetpharm node scripts/import-selfhost.mjs
// Run `npm run db:migrate` on the new database first. The target tables must be empty
// (the script refuses otherwise) so it can never mix or overwrite data. Read-only on the old database.
import pg from 'pg';

const { OLD_DATABASE_URL, DATABASE_URL } = process.env;
if (!OLD_DATABASE_URL || !DATABASE_URL) {
  console.error('Set OLD_DATABASE_URL (selfhost database) and DATABASE_URL (new database).');
  process.exit(2);
}

const TABLES = ['Locations', 'Staff', 'Sessions', 'OtpCodes', 'Items', 'Batches', 'Packages', 'AuditLog', 'PackageEvents', 'Shipments', 'Requests', 'Recalls', 'StockCounts'];
const AUTONUMBER = { Packages: 'serialNo', Shipments: 'boxNo', Requests: 'requestNo', StockCounts: 'countNo' };

const oldDb = new pg.Client({ connectionString: OLD_DATABASE_URL });
const newDb = new pg.Client({ connectionString: DATABASE_URL });
await oldDb.connect();
await newDb.connect();

async function columns(table) {
  const r = await newDb.query(
    `SELECT column_name, data_type FROM information_schema.columns WHERE table_schema = 'public' AND table_name = $1`,
    [table],
  );
  return new Map(r.rows.map(c => [c.column_name, c.data_type]));
}

function coerce(value, type) {
  if (value === null || value === undefined || value === '') return null;
  if (type === 'boolean') return value === true || value === 'true';
  if (type === 'bigint' || type === 'double precision' || type === 'integer' || type === 'numeric') {
    const n = Number(value);
    return Number.isFinite(n) ? n : null;
  }
  if (type === 'jsonb' || type === 'json') return JSON.stringify(value);
  if (Array.isArray(value)) return JSON.stringify(value);
  return typeof value === 'object' ? JSON.stringify(value) : String(value);
}

try {
  for (const table of TABLES) {
    const exists = await oldDb.query(`SELECT to_regclass($1) AS t`, [`"${table}"`]);
    if (!exists.rows[0].t) {
      console.log(`${table}: not in old database, skipped`);
      continue;
    }
    const n = await newDb.query(`SELECT count(*)::int AS n FROM "${table}"`);
    if (n.rows[0].n > 0) throw new Error(`${table} in the new database is not empty; refusing to import`);
  }

  await newDb.query('BEGIN');
  for (const table of TABLES) {
    const exists = await oldDb.query(`SELECT to_regclass($1) AS t`, [`"${table}"`]);
    if (!exists.rows[0].t) continue;
    const cols = await columns(table);
    const { rows } = await oldDb.query(`SELECT id::text AS id, data, created_at FROM "${table}" ORDER BY created_at`);
    let skippedFields = new Set();
    for (const row of rows) {
      const rec = { id: row.id, createdAt: row.created_at, ...row.data };
      const names = [];
      const values = [];
      for (const [k, v] of Object.entries(rec)) {
        if (!cols.has(k)) {
          skippedFields.add(k);
          continue;
        }
        names.push(`"${k}"`);
        values.push(k === 'createdAt' ? row.created_at : coerce(v, cols.get(k)));
      }
      const ph = values.map((_, i) => `$${i + 1}`).join(', ');
      await newDb.query(`INSERT INTO "${table}" (${names.join(', ')}) VALUES (${ph})`, values);
    }
    const auto = AUTONUMBER[table];
    if (auto) {
      await newDb.query(
        `SELECT setval(pg_get_serial_sequence('"${table}"', '${auto}'), GREATEST((SELECT COALESCE(max("${auto}"), 0) FROM "${table}"), 1), (SELECT count(*) > 0 FROM "${table}"))`,
      );
    }
    skippedFields.delete('id');
    skippedFields.delete('createdAt');
    console.log(`${table}: ${rows.length} rows${skippedFields.size ? ` (ignored unknown fields: ${[...skippedFields].join(', ')})` : ''}`);
  }
  await newDb.query('COMMIT');
  console.log('import complete');
} catch (e) {
  await newDb.query('ROLLBACK').catch(() => {});
  console.error('import failed, nothing was written:', e.message);
  process.exitCode = 1;
} finally {
  await oldDb.end();
  await newDb.end();
}

#!/usr/bin/env node
// Test/CI only: empties the database (drops and recreates the public schema) so that a fresh
// `npm run db:migrate` + `npm run db:seed` can run before E2E. Unit/API tests leave rows behind
// (extra staff, locations, packages), which would make the seeded demo state non-deterministic.
// Refuses unless CONFIRM_DB_RESET=yes and DATABASE_URL points at localhost.
// Usage: CONFIRM_DB_RESET=yes DATABASE_URL=postgres://... node scripts/reset-db.mjs
import pg from 'pg';

const url = process.env.DATABASE_URL;
if (!url) {
  console.error('DATABASE_URL is not set');
  process.exit(1);
}
if (process.env.CONFIRM_DB_RESET !== 'yes') {
  console.error('Refusing to wipe the database: set CONFIRM_DB_RESET=yes (test databases only).');
  process.exit(1);
}
const host = new URL(url).hostname;
if (!['localhost', '127.0.0.1', '::1'].includes(host)) {
  console.error(`Refusing to wipe a non-local database (host: ${host}).`);
  process.exit(1);
}
const client = new pg.Client({ connectionString: url });
await client.connect();
try {
  await client.query('DROP SCHEMA IF EXISTS public CASCADE');
  await client.query('CREATE SCHEMA public');
  console.log('database reset: public schema recreated');
} finally {
  await client.end();
}

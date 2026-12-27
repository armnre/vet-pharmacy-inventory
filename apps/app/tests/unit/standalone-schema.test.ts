import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { TABLES } from '../../standalone/platform/db/schema';

const dir = join(__dirname, '../../db/migrations');
const sql = readdirSync(dir)
  .filter(f => f.endsWith('.sql'))
  .sort()
  .map(f => readFileSync(join(dir, f), 'utf8').replace(/--[^\n]*/g, ''))
  .join('\n');

/** Splits a CREATE TABLE body on top-level commas (commas inside type/default parentheses stay together). */
function splitColumns(body: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < body.length; i++) {
    const ch = body[i];
    if (ch === '(') depth++;
    else if (ch === ')') depth--;
    else if (ch === ',' && depth === 0) {
      out.push(body.slice(start, i));
      start = i + 1;
    }
  }
  out.push(body.slice(start));
  return out;
}

function migrationColumns() {
  const cols = new Map<string, Set<string>>();
  const add = (table: string, col: string) => cols.set(table, (cols.get(table) ?? new Set()).add(col));
  for (const m of sql.matchAll(/CREATE TABLE(?: IF NOT EXISTS)? "([^"]+)"\s*\(([\s\S]*?)\);/g)) {
    for (const part of splitColumns(m[2])) {
      const name = part.trim().match(/^"([^"]+)"/);
      if (name) add(m[1], name[1]);
    }
  }
  for (const m of sql.matchAll(/ALTER TABLE(?: IF EXISTS)? "([^"]+)"\s+ADD COLUMN(?: IF NOT EXISTS)? "([^"]+)"/g)) add(m[1], m[2]);
  return cols;
}

describe('standalone PostgreSQL adapter schema', () => {
  // The adapter only reads and writes columns listed in TABLES. A column added by a migration but missing there is
  // silently dropped on read (e.g. Settings.qrAsLink always came back false) even though the SQL queries work.
  it('lists every column created or altered by the numbered migrations', () => {
    const tables = TABLES as Record<string, Record<string, string>>;
    const missing: string[] = [];
    for (const [table, cols] of migrationColumns()) {
      const known = tables[table];
      if (!known) {
        missing.push(`${table} (whole table)`);
        continue;
      }
      for (const col of cols) {
        if (col === 'id') continue;
        if (!(col in known)) missing.push(`${table}.${col}`);
      }
    }
    expect(missing).toEqual([]);
  });
});

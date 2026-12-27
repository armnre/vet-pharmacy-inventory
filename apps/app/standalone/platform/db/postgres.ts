/**
 * PostgreSQL implementation of the Zite table-client interface used by this app:
 * findAll / findOne / create / update / delete / bulkCreate, plus read-only sql().
 * Tables and columns use the Zite SDK names ("Packages"."serialNo"), so SQL written
 * against zite.sql() runs unchanged here.
 */
import { AsyncLocalStorage } from 'node:async_hooks';
import pg from 'pg';
import { TABLES, type ColumnKind } from './schema';

type Row = Record<string, unknown>;
type Op = { in?: unknown[]; notIn?: unknown[]; not?: unknown; contains?: string; lt?: unknown; lte?: unknown; gt?: unknown; gte?: unknown };
type Filters = Record<string, unknown>;
type Sort = { field: string; direction?: 'asc' | 'desc' }[];

let pool: pg.Pool | undefined;
export function getPool() {
  if (!pool) {
    const url = process.env.DATABASE_URL;
    if (!url) throw new Error('DATABASE_URL is not set');
    pool = new pg.Pool({ connectionString: url, max: Number(process.env.DB_POOL_MAX || 10) });
    // Idle clients terminated by PostgreSQL (restart, admin command, network drop) emit 'error' on the pool;
    // without a listener Node treats it as unhandled and exits. The pool discards the broken client itself.
    pool.on('error', err => console.error('postgres pool idle client error:', err.message));
  }
  return pool;
}
/** The client of the transaction this async call chain runs in, if any. */
const txStore = new AsyncLocalStorage<pg.PoolClient>();
const db = (): Pick<pg.PoolClient, 'query'> => txStore.getStore() ?? getPool();

/**
 * Runs fn in one PostgreSQL transaction: every table-client call made inside it (also from
 * nested helpers) uses the same connection, so it all commits or all rolls back.
 * Nested calls join the outer transaction.
 */
export async function transaction<R>(fn: () => Promise<R>): Promise<R> {
  if (txStore.getStore()) return fn();
  const client = await getPool().connect();
  try {
    await client.query('BEGIN');
    const out = await txStore.run(client, fn);
    await client.query('COMMIT');
    return out;
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    throw e;
  } finally {
    client.release();
  }
}

export async function closePool() {
  await pool?.end();
  pool = undefined;
}

const q = (id: string) => `"${id.replace(/"/g, '""')}"`;
const MAX_LIMIT = 2000;

export class DbError extends Error {
  constructor(message: string, public status = 400) {
    super(message);
  }
}

function columnsOf(table: string): Record<string, ColumnKind> {
  const cols = (TABLES as Record<string, Record<string, ColumnKind>>)[table];
  if (!cols) throw new DbError(`Unknown table ${table}`);
  return cols;
}

/** Postgres row → record as Zite returns it: unset fields are absent, times are ISO strings. */
function toRecord(row: Row, cols: Record<string, ColumnKind>): Row {
  const out: Row = { id: row.id };
  for (const [k, kind] of Object.entries(cols)) {
    const v = row[k];
    if (v === null || v === undefined) continue;
    if (kind === 'created') out[k] = v instanceof Date ? v.toISOString() : String(v);
    else if (kind === 'serial' || kind === 'number') out[k] = Number(v);
    else out[k] = v;
  }
  return out;
}

/** Writable value: '' clears a text field (as in Zite), numbers given as strings are parsed. */
function toDb(kind: ColumnKind, v: unknown) {
  if (v === undefined || v === null) return null;
  if (kind === 'text') return v === '' ? null : String(v);
  if (kind === 'number') {
    if (v === '') return null;
    const n = Number(v);
    if (Number.isNaN(n)) throw new DbError('Invalid number');
    return n;
  }
  if (kind === 'boolean') return Boolean(v);
  return v;
}

function where(filters: Filters | undefined, cols: Record<string, ColumnKind>, params: unknown[], id?: string) {
  const parts: string[] = [];
  const p = (v: unknown) => {
    params.push(v);
    return `$${params.length}`;
  };
  if (id !== undefined) parts.push(`"id" = ${p(id)}`);
  for (const [field, raw] of Object.entries(filters ?? {})) {
    if (raw === undefined) continue;
    if (field !== 'id' && !(field in cols)) throw new DbError(`Unknown field ${field}`);
    const c = q(field);
    const kind: ColumnKind = field === 'id' ? 'text' : cols[field];
    const conv = (v: unknown) => (kind === 'created' ? v : toDb(kind === 'serial' ? 'number' : kind, v));
    if (raw !== null && typeof raw === 'object' && !Array.isArray(raw)) {
      const o = raw as Op;
      if (o.in !== undefined) parts.push(o.in.length ? `${c} = ANY(${p(o.in.map(conv))})` : 'FALSE');
      if (o.notIn !== undefined && o.notIn.length) parts.push(`(${c} IS NULL OR NOT (${c} = ANY(${p(o.notIn.map(conv))})))`);
      if ('not' in o) parts.push(o.not === null ? `${c} IS NOT NULL` : `(${c} IS NULL OR ${c} <> ${p(conv(o.not))})`);
      if (o.contains !== undefined) parts.push(`${c}::text ILIKE ${p(`%${String(o.contains).replace(/[%_\\]/g, m => `\\${m}`)}%`)}`);
      if (o.lt !== undefined) parts.push(`${c} < ${p(conv(o.lt))}`);
      if (o.lte !== undefined) parts.push(`${c} <= ${p(conv(o.lte))}`);
      if (o.gt !== undefined) parts.push(`${c} > ${p(conv(o.gt))}`);
      if (o.gte !== undefined) parts.push(`${c} >= ${p(conv(o.gte))}`);
    } else if (raw === null) parts.push(`${c} IS NULL`);
    else parts.push(`${c} = ${p(conv(raw))}`);
  }
  return parts.length ? `WHERE ${parts.join(' AND ')}` : '';
}

function select(fields: string[] | undefined, cols: Record<string, ColumnKind>) {
  if (!fields?.length) return '*';
  for (const f of fields) if (f !== 'id' && !(f in cols)) throw new DbError(`Unknown field ${f}`);
  return ['id', ...fields.filter(f => f !== 'id')].map(q).join(', ');
}

export function createTableClient<T, I>(table: string) {
  const cols = columnsOf(table);
  const writable = Object.entries(cols).filter(([, k]) => k !== 'serial' && k !== 'created');
  const writeRow = (record: Partial<I>) => {
    const keys: string[] = [];
    const vals: unknown[] = [];
    for (const [k, kind] of writable) {
      if (!(k in (record as object))) continue;
      keys.push(k);
      vals.push(toDb(kind, (record as Row)[k]));
    }
    return { keys, vals };
  };

  return {
    async findAll(opts: { filters?: Filters; sort?: Sort; offset?: number; limit?: number; fields?: string[] } = {}) {
      const limit = opts.limit ?? 500;
      if (limit > MAX_LIMIT) throw new DbError(`limit may not exceed ${MAX_LIMIT}`);
      const params: unknown[] = [];
      const w = where(opts.filters, cols, params);
      const order = (opts.sort ?? []).map(s => {
        if (s.field !== 'id' && !(s.field in cols)) throw new DbError(`Unknown sort field ${s.field}`);
        return `${q(s.field)} ${s.direction === 'desc' ? 'DESC NULLS LAST' : 'ASC NULLS FIRST'}`;
      });
      order.push('"id" ASC');
      params.push(limit + 1, opts.offset ?? 0);
      const sql = `SELECT ${select(opts.fields, cols)} FROM ${q(table)} ${w} ORDER BY ${order.join(', ')} LIMIT $${params.length - 1} OFFSET $${params.length}`;
      const { rows } = await db().query(sql, params);
      return { records: rows.slice(0, limit).map(r => toRecord(r, cols)) as T[], hasMore: rows.length > limit };
    },

    async findOne(opts: { id?: string; filters?: Filters; fields?: string[] }): Promise<T | undefined> {
      // As in Zite: an undefined filter value, or no id and no filters, matches nothing.
      if (Object.values(opts.filters ?? {}).some(v => v === undefined)) return undefined;
      if (opts.id === undefined && !Object.keys(opts.filters ?? {}).length) return undefined;
      const params: unknown[] = [];
      const w = where(opts.filters, cols, params, opts.id);
      const { rows } = await db().query(`SELECT ${select(opts.fields, cols)} FROM ${q(table)} ${w} ORDER BY "id" LIMIT 1`, params);
      return rows[0] ? (toRecord(rows[0], cols) as T) : undefined;
    },

    async create(opts: { record: Partial<I> }): Promise<T> {
      const { keys, vals } = writeRow(opts.record);
      const sql = keys.length
        ? `INSERT INTO ${q(table)} (${keys.map(q).join(', ')}) VALUES (${keys.map((_, i) => `$${i + 1}`).join(', ')}) RETURNING *`
        : `INSERT INTO ${q(table)} DEFAULT VALUES RETURNING *`;
      const { rows } = await db().query(sql, vals);
      return toRecord(rows[0], cols) as T;
    },

    async update(opts: { id: string; record: Partial<I> }) {
      const { keys, vals } = writeRow(opts.record);
      if (!keys.length) return { id: opts.id, fields: {} as Partial<T> };
      vals.push(opts.id);
      const { rows } = await db().query(
        `UPDATE ${q(table)} SET ${keys.map((k, i) => `${q(k)} = $${i + 1}`).join(', ')} WHERE "id" = $${vals.length} RETURNING *`,
        vals,
      );
      if (!rows[0]) throw new DbError('Record not found', 404);
      return { id: opts.id, fields: toRecord(rows[0], cols) as Partial<T> };
    },

    /**
     * Compare-and-set (standalone driver only): updates the row only while every `expect`
     * filter still matches, so two people acting on one package can't both win. Returns false when it lost.
     */
    async updateIf(opts: { id: string; expect: Filters; record: Partial<I> }): Promise<boolean> {
      const { keys, vals } = writeRow(opts.record);
      const params: unknown[] = [...vals];
      const w = where(opts.expect, cols, params, opts.id);
      const res = await db().query(`UPDATE ${q(table)} SET ${keys.map((k, i) => `${q(k)} = $${i + 1}`).join(', ')} ${w}`, params);
      return (res.rowCount ?? 0) === 1;
    },

    async delete(opts: { id: string }) {
      await db().query(`DELETE FROM ${q(table)} WHERE "id" = $1`, [opts.id]);
      return { success: true as const, id: opts.id };
    },

    async bulkCreate(opts: { records: Partial<I>[]; matchOn?: string[] }) {
      if (opts.records.length > 100) throw new DbError('bulkCreate accepts at most 100 records');
      return transaction(async () => {
        const client = db();
        const out: T[] = [];
        for (const record of opts.records) {
          if (opts.matchOn?.length) {
            const params: unknown[] = [];
            const match = Object.fromEntries(opts.matchOn.map(f => [f, (record as Row)[f] ?? null]));
            const w = where(match, cols, params);
            const found = await client.query(`SELECT "id" FROM ${q(table)} ${w} LIMIT 1 FOR UPDATE`, params);
            if (found.rows[0]) {
              const { keys, vals } = writeRow(record);
              vals.push(found.rows[0].id);
              const { rows } = await client.query(
                `UPDATE ${q(table)} SET ${keys.map((k, i) => `${q(k)} = $${i + 1}`).join(', ')} WHERE "id" = $${vals.length} RETURNING *`,
                vals,
              );
              out.push(toRecord(rows[0], cols) as T);
              continue;
            }
          }
          const { keys, vals } = writeRow(record);
          const { rows } = await client.query(
            keys.length
              ? `INSERT INTO ${q(table)} (${keys.map(q).join(', ')}) VALUES (${keys.map((_, i) => `$${i + 1}`).join(', ')}) RETURNING *`
              : `INSERT INTO ${q(table)} DEFAULT VALUES RETURNING *`,
            vals,
          );
          out.push(toRecord(rows[0], cols) as T);
        }
        return { success: true, records: out };
      });
    },
  };
}

/** Read-only SQL, like zite.sql(): SELECT/WITH only, inside a READ ONLY transaction, capped at 2000 rows. */
export function createSqlClient() {
  return async ({ query, params = [] }: { query: string; params?: unknown[] }) => {
    if (!/^\s*(select|with)\b/i.test(query)) throw new DbError('Only SELECT statements are allowed');
    const shape = (res: pg.QueryResult) => {
      const rows = res.rows.slice(0, MAX_LIMIT);
      return { rows, columns: res.fields.map(f => ({ name: f.name, originalName: f.name })), rowCount: rows.length, truncated: res.rows.length > MAX_LIMIT };
    };
    // Inside a transaction, read through it (sees its own writes, needs no second connection).
    const tx = txStore.getStore();
    if (tx) return shape(await tx.query(query, params));
    const client = await getPool().connect();
    try {
      await client.query("BEGIN READ ONLY; SET LOCAL statement_timeout = '10s'");
      const res = await client.query(query, params);
      await client.query('COMMIT');
      return shape(res);
    } catch (e) {
      await client.query('ROLLBACK').catch(() => {});
      throw e;
    } finally {
      client.release();
    }
  };
}

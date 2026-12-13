// Self-hosted replacement for `zitejs/db`: the same table-client API, stored in PostgreSQL.
// Each table is `"<Name>" (id uuid, data jsonb, created_at, updated_at)`; see sql/schema.sql.
import pg from 'pg';

let pool: pg.Pool | undefined;
const db = () => (pool ??= new pg.Pool({ connectionString: process.env.DATABASE_URL, max: Number(process.env.DB_POOL_MAX ?? 10) }));

type Rec = Record<string, unknown> & { id: string };
type Filters = Record<string, unknown>;
type Sort = { field: string; direction?: 'asc' | 'desc' }[];

// Autonumber fields per table (backed by a sequence).
const AUTONUMBER: Record<string, string> = { Packages: 'serialNo', Shipments: 'boxNo', Requests: 'requestNo', StockCounts: 'countNo' };
const SAFE = /^[A-Za-z_][A-Za-z0-9_]*$/;
const ident = (f: string) => {
  if (!SAFE.test(f)) throw new Error(`Invalid field name: ${f}`);
  return f;
};

function where(filters: Filters | undefined, params: unknown[]) {
  const parts: string[] = [];
  const p = (v: unknown) => {
    params.push(v);
    return `$${params.length}`;
  };
  for (const [key, raw] of Object.entries(filters ?? {})) {
    if (raw === undefined) continue;
    if (key === 'id') {
      if (raw && typeof raw === 'object' && 'in' in raw) parts.push(`id::text = ANY(${p((raw as { in: string[] }).in)}::text[])`);
      else parts.push(`id::text = ${p(String(raw))}`);
      continue;
    }
    const f = ident(key);
    const col = `data->'${f}'`;
    const txt = `data->>'${f}'`;
    const eq = (v: unknown) => {
      if (v === null) return `(${col} IS NULL OR ${col} = 'null'::jsonb)`;
      if (v === false) return `(${col} IS NULL OR ${col} IN ('false'::jsonb, 'null'::jsonb))`;
      return `data @> ${p(JSON.stringify({ [f]: v }))}::jsonb`;
    };
    if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
      parts.push(eq(raw));
      continue;
    }
    for (const [op, v] of Object.entries(raw as Record<string, unknown>)) {
      if (v === undefined) continue;
      if (op === 'in') {
        const list = v as unknown[];
        parts.push(list.length ? `${col} IN (SELECT jsonb_array_elements(${p(JSON.stringify(list))}::jsonb))` : 'FALSE');
      } else if (op === 'notIn') {
        const list = v as unknown[];
        if (list.length) parts.push(`(${col} IS NULL OR ${col} NOT IN (SELECT jsonb_array_elements(${p(JSON.stringify(list))}::jsonb)))`);
      } else if (op === 'not') {
        parts.push(v === null ? `(${col} IS NOT NULL AND ${col} <> 'null'::jsonb)` : `NOT (${eq(v)})`);
      } else if (op === 'contains') {
        parts.push(`${txt} ILIKE '%' || ${p(String(v))} || '%'`);
      } else if (['lt', 'lte', 'gt', 'gte'].includes(op)) {
        const sym = { lt: '<', lte: '<=', gt: '>', gte: '>=' }[op as 'lt'];
        parts.push(typeof v === 'number' ? `(${txt})::numeric ${sym} ${p(v)}` : `${txt} ${sym} ${p(String(v))}`);
      } else throw new Error(`Unsupported filter operator: ${op}`);
    }
  }
  return parts.length ? `WHERE ${parts.join(' AND ')}` : '';
}

const order = (sort?: Sort) =>
  sort?.length
    ? `ORDER BY ${sort.map(s => (s.field === 'id' ? 'id' : `data->'${ident(s.field)}'`) + (s.direction === 'desc' ? ' DESC NULLS LAST' : ' ASC NULLS LAST')).join(', ')}, created_at`
    : 'ORDER BY created_at';

const toRec = (row: { id: string; data: Record<string, unknown> }): Rec => ({ ...row.data, id: row.id });

function createTableClient<T = Rec, I = Record<string, unknown>>(table: string) {
  const t = `"${table}"`;
  const prepare = async (record: Record<string, unknown>, client: pg.Pool | pg.PoolClient) => {
    const data: Record<string, unknown> = { ...record };
    delete data.id;
    for (const k of Object.keys(data)) if (data[k] === undefined) delete data[k];
    data.createdAt ??= new Date().toISOString();
    const auto = AUTONUMBER[table];
    if (auto) {
      const { rows } = await client.query(`SELECT nextval('"${table}_${auto}_seq"') AS n`);
      data[auto] = Number(rows[0].n);
    }
    return data;
  };
  return {
    async findAll(opts: { filters?: Filters; sort?: Sort; limit?: number; offset?: number; fields?: string[] } = {}) {
      const params: unknown[] = [];
      const limit = Math.min(opts.limit ?? 500, 2000);
      const sql = `SELECT id, data FROM ${t} ${where(opts.filters, params)} ${order(opts.sort)} LIMIT ${limit + 1} OFFSET ${Math.max(0, Number(opts.offset ?? 0))}`;
      const { rows } = await db().query(sql, params);
      return { records: rows.slice(0, limit).map(toRec) as T[], hasMore: rows.length > limit };
    },
    async findOne(opts: { id?: string; filters?: Filters; fields?: string[] }) {
      if (opts.id === undefined && !opts.filters) return undefined;
      if (opts.filters && Object.values(opts.filters).some(v => v === undefined) && opts.id === undefined) return undefined;
      const params: unknown[] = [];
      const f = { ...(opts.filters ?? {}), ...(opts.id !== undefined ? { id: opts.id } : {}) };
      if (opts.id !== undefined && !/^[0-9a-f-]{36}$/i.test(opts.id)) return undefined;
      const { rows } = await db().query(`SELECT id, data FROM ${t} ${where(f, params)} ${order()} LIMIT 1`, params);
      return rows[0] ? (toRec(rows[0]) as T) : undefined;
    },
    async create({ record }: { record: I }) {
      const data = await prepare(record as Record<string, unknown>, db());
      const { rows } = await db().query(`INSERT INTO ${t} (id, data) VALUES (gen_random_uuid(), $1::jsonb) RETURNING id, data`, [JSON.stringify(data)]);
      return toRec(rows[0]) as T;
    },
    async update({ id, record }: { id: string; record: Partial<I> }) {
      const patch: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(record as Record<string, unknown>)) if (v !== undefined && k !== 'id') patch[k] = v;
      const { rows } = await db().query(`UPDATE ${t} SET data = data || $2::jsonb, updated_at = now() WHERE id::text = $1 RETURNING id, data`, [id, JSON.stringify(patch)]);
      if (!rows[0]) throw new Error('Record not found');
      return { id, fields: rows[0].data as Partial<T> };
    },
    async delete({ id }: { id: string }) {
      await db().query(`DELETE FROM ${t} WHERE id::text = $1`, [id]);
      return { success: true as const, id };
    },
    async bulkCreate({ records, matchOn }: { records: I[]; matchOn?: string[] }) {
      if (records.length > 100) throw new Error('bulkCreate accepts at most 100 records');
      const client = await db().connect();
      try {
        await client.query('BEGIN');
        const out: T[] = [];
        for (const r of records as Record<string, unknown>[]) {
          if (matchOn?.length) {
            const params: unknown[] = [];
            const m = Object.fromEntries(matchOn.map(k => [k, r[k]]));
            const { rows } = await client.query(`SELECT id FROM ${t} ${where(m, params)} LIMIT 1`, params);
            if (rows[0]) {
              const u = await client.query(`UPDATE ${t} SET data = data || $2::jsonb, updated_at = now() WHERE id = $1 RETURNING id, data`, [rows[0].id, JSON.stringify(r)]);
              out.push(toRec(u.rows[0]) as T);
              continue;
            }
          }
          const data = await prepare(r, client);
          const { rows } = await client.query(`INSERT INTO ${t} (id, data) VALUES (gen_random_uuid(), $1::jsonb) RETURNING id, data`, [JSON.stringify(data)]);
          out.push(toRec(rows[0]) as T);
        }
        await client.query('COMMIT');
        return { success: true, records: out };
      } catch (e) {
        await client.query('ROLLBACK');
        throw e;
      } finally {
        client.release();
      }
    },
  };
}

// Types come from the generated Zite schema so app code type-checks unchanged.
import type { zite as ZiteTyped } from '../../.zite/db';

export const zite = {
  locations: createTableClient('Locations'),
  staff: createTableClient('Staff'),
  sessions: createTableClient('Sessions'),
  otpCodes: createTableClient('OtpCodes'),
  items: createTableClient('Items'),
  batches: createTableClient('Batches'),
  packages: createTableClient('Packages'),
  auditLog: createTableClient('AuditLog'),
  packageEvents: createTableClient('PackageEvents'),
  shipments: createTableClient('Shipments'),
  requests: createTableClient('Requests'),
  recalls: createTableClient('Recalls'),
  stockCounts: createTableClient('StockCounts'),
} as unknown as typeof ZiteTyped;

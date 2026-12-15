/**
 * Runs against a real PostgreSQL when DATABASE_URL is set (CI provides one); skipped otherwise.
 * Tables must exist: run `npm run db:migrate` first.
 */
import { afterAll, describe, expect, it } from 'vitest';

const enabled = Boolean(process.env.DATABASE_URL);
describe.skipIf(!enabled)('PostgreSQL adapter (zitejs/db interface)', async () => {
  const { zite } = await import('../../standalone/platform/db/index');
  const { closePool, getPool } = await import('../../standalone/platform/db/postgres');
  const tag = `t${Date.now()}`;
  afterAll(async () => {
    await getPool().query(`DELETE FROM "Packages" WHERE "batchNumber" LIKE $1`, [`${tag}%`]);
    await getPool().query(`DELETE FROM "Items" WHERE name LIKE $1`, [`${tag}%`]);
    await closePool();
  });

  it('create / findOne / update / delete', async () => {
    const item = await zite.items.create({ record: { name: `${tag}-a`, minStock: 3, active: true } });
    expect(item.id).toBeTruthy();
    expect(item.minStock).toBe(3);
    expect((await zite.items.findOne({ id: item.id }))?.name).toBe(`${tag}-a`);
    const upd = await zite.items.update({ id: item.id, record: { minStock: 5, category: '' } });
    expect(upd.fields.minStock).toBe(5);
    expect(upd.fields.category).toBeUndefined();
    await zite.items.delete({ id: item.id });
    expect(await zite.items.findOne({ id: item.id })).toBeUndefined();
  });

  it('findOne with an undefined filter value matches nothing', async () => {
    expect(await zite.items.findOne({ filters: { name: undefined } })).toBeUndefined();
    expect(await zite.items.findOne({})).toBeUndefined();
  });

  it('autonumbers, filters, sort, paging', async () => {
    const { records } = await zite.packages.bulkCreate({
      records: Array.from({ length: 5 }, (_, i) => ({ batchNumber: `${tag}-b`, status: i < 3 ? 'active' : 'used', shipmentId: i === 0 ? 'box1' : '' })),
    });
    expect(records).toHaveLength(5);
    expect(records[1].serialNo! - records[0].serialNo!).toBe(1);
    const active = await zite.packages.findAll({ filters: { batchNumber: `${tag}-b`, status: { in: ['active'] } } });
    expect(active.records).toHaveLength(3);
    const set = await zite.packages.findAll({ filters: { batchNumber: `${tag}-b`, shipmentId: { not: null } } });
    expect(set.records).toHaveLength(1);
    const none = await zite.packages.findAll({ filters: { batchNumber: `${tag}-b`, status: { in: [] } } });
    expect(none.records).toHaveLength(0);
    const page = await zite.packages.findAll({ filters: { batchNumber: `${tag}-b` }, sort: [{ field: 'serialNo', direction: 'desc' }], limit: 2 });
    expect(page.hasMore).toBe(true);
    expect(page.records[0].serialNo).toBe(records[4].serialNo);
    await expect(zite.packages.findAll({ limit: 2001 })).rejects.toThrow();
  });

  it('updateIf: 20 concurrent claims on one package → exactly one wins (B8)', async () => {
    const { records } = await zite.packages.bulkCreate({ records: [{ batchNumber: `${tag}-c`, status: 'active' }] });
    const id = records[0].id;
    const cas = (zite.packages as unknown as { updateIf: (o: object) => Promise<boolean> }).updateIf;
    const results = await Promise.all(Array.from({ length: 20 }, () => cas({ id, expect: { status: 'active' }, record: { status: 'used' } })));
    expect(results.filter(Boolean)).toHaveLength(1);
  });

  it('bulkCreate upserts on matchOn', async () => {
    await zite.items.bulkCreate({ records: [{ name: `${tag}-u`, minStock: 1 }], matchOn: ['name'] });
    await zite.items.bulkCreate({ records: [{ name: `${tag}-u`, minStock: 9 }], matchOn: ['name'] });
    const { records } = await zite.items.findAll({ filters: { name: `${tag}-u` } });
    expect(records).toHaveLength(1);
    expect(records[0].minStock).toBe(9);
  });

  it('sql() is read-only', async () => {
    const r = await zite.sql({ query: 'SELECT count(*)::int AS n FROM "Items"' });
    expect(typeof r.rows[0].n).toBe('number');
    await expect(zite.sql({ query: 'DELETE FROM "Items"' })).rejects.toThrow();
    await expect(zite.sql({ query: 'WITH x AS (DELETE FROM "Items" RETURNING 1) SELECT * FROM x' })).rejects.toThrow();
  });
});

/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * Round 1 (fix/stabilize-security), through the real server functions on real PostgreSQL:
 * password sign-in throttling and timing, PBKDF2 upgrade, price/people leaks, session cleanup,
 * unique supplier invoice numbers, dashboard/stock beyond 2000 packages.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

// Lets a test choose the client IP the Node entry would have resolved.
const header = vi.hoisted(() => ({ ip: '' }));
vi.mock('@tanstack/react-start/server', () => ({
  getRequestHeader: (name: string) => (name === 'x-vetpharm-client-ip' ? header.ip || undefined : undefined),
}));

const enabled = Boolean(process.env.DATABASE_URL);
type Call = (o?: { data: Record<string, unknown> }) => Promise<any>;

describe.skipIf(!enabled)('security and data integrity (round 1)', async () => {
  const { zite } = await import('../../standalone/platform/db/index');
  const { closePool, getPool } = await import('../../standalone/platform/db/postgres');
  const { sha256 } = await import('../../src/lib/crypto.server');
  const pw = await import('../../src/lib/password.server');
  const auth = await import('../../src/lib/auth.functions');
  const ops = await import('../../src/lib/ops.functions');
  const ship = await import('../../src/lib/shipping.functions');
  const inv = await import('../../src/lib/invoices.functions');
  const arch = await import('../../src/lib/archive.functions');
  const signIn = auth.passwordSignIn as unknown as Call;
  const tag = `sec${Date.now()}`;
  const tokens = { admin: `tok-a-${tag}`, branch: `tok-b-${tag}`, keeper: `tok-k-${tag}` };
  let loc = '';
  let dest = '';
  let other = '';
  let itemId = '';

  const staffWith = async (role: string, token: string, locationIds: string[], username?: string, passwordHash?: string) => {
    const s = await zite.staff.create({
      record: { name: `${tag}-${role}`, phone: `09${String(Math.floor(Math.random() * 1e9)).padStart(9, '0')}`, role, locationIds: JSON.stringify(locationIds), active: true, username: username ?? null, passwordHash: passwordHash ?? null } as never,
    });
    await zite.sessions.create({ record: { token: await sha256(token), staffId: s.id, expiresAt: new Date(Date.now() + 3600_000).toISOString() } });
    return s;
  };

  beforeAll(async () => {
    process.env.SMS_PROVIDER = 'demo';
    loc = (await zite.locations.create({ record: { name: `${tag}-wh`, kind: 'warehouse', isCentral: true, active: true } })).id;
    dest = (await zite.locations.create({ record: { name: `${tag}-br`, kind: 'branch', active: true } })).id;
    other = (await zite.locations.create({ record: { name: `${tag}-far`, kind: 'branch', active: true } })).id;
    itemId = (await zite.items.create({ record: { name: `${tag}-drug`, minStock: 3500, withdrawalDays: 0, active: true, unitPrice: 1234 } as never })).id;
    await staffWith('admin', tokens.admin, [loc, dest, other]);
    await staffWith('branch', tokens.branch, [loc]);
    await staffWith('keeper', tokens.keeper, [loc]);
  });
  afterAll(async () => {
    header.ip = '';
    await getPool().query(`DELETE FROM "Packages" WHERE upper("batchNumber") LIKE upper($1)`, [`${tag}%`]);
    await closePool();
  });

  describe('password sign-in', () => {
    it('5 failures per username lock it for 10 minutes, even with the right password, with one message', async () => {
      const username = `${tag}-u1`;
      await staffWith('admin', `t-${tag}-u1`, [loc], username, await pw.hashPassword('right-password'));
      header.ip = '10.0.0.1';
      const msgs = new Set<string>();
      for (let i = 0; i < 5; i++) {
        const e = await signIn({ data: { username, password: 'wrong' } }).catch(x => x);
        expect(e.code).toBe('UNAUTHORIZED');
        msgs.add(e.message);
      }
      const locked = await signIn({ data: { username, password: 'right-password' } }).catch(x => x);
      expect(locked.code).toBe('UNAUTHORIZED');
      msgs.add(locked.message);
      const missing = await signIn({ data: { username: `${tag}-nobody`, password: 'x' } }).catch(x => x);
      msgs.add(missing.message);
      expect(msgs.size).toBe(1);
      // after the window the right password works again
      await getPool().query(`UPDATE "LoginAttempts" SET "createdAt" = now() - interval '11 minutes' WHERE "username" = $1`, [username]);
      const ok = await signIn({ data: { username, password: 'right-password' } });
      expect(ok.token).toBeTruthy();
    });

    it('20 failures from one IP lock that IP for every username', async () => {
      header.ip = '10.0.0.77';
      const username = `${tag}-u2`;
      await staffWith('admin', `t-${tag}-u2`, [loc], username, await pw.hashPassword('right-password'));
      for (let i = 0; i < 20; i++) await signIn({ data: { username: `${tag}-spray${i % 4}`, password: 'x' } }).catch(() => null);
      await expect(signIn({ data: { username, password: 'right-password' } })).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
      header.ip = '10.0.0.78';
      expect((await signIn({ data: { username, password: 'right-password' } })).token).toBeTruthy();
    }, 60_000); // 20+ PBKDF2 (600k iterations) verifications; slow on shared CI runners

    it('a missing user takes about as long as a wrong password', async () => {
      header.ip = '10.0.0.2';
      const username = `${tag}-u3`;
      await staffWith('admin', `t-${tag}-u3`, [loc], username, await pw.hashPassword('right-password'));
      const time = async (u: string) => {
        const t = performance.now();
        await signIn({ data: { username: u, password: 'wrong' } }).catch(() => null);
        return performance.now() - t;
      };
      await time(`${tag}-warmup`);
      // Alternating samples (so CPU throttling on a shared runner hits both paths equally) and the median of each,
      // instead of two consecutive runs each. Without the dummy check the missing-user ratio collapses to ~0.05.
      const wrongS: number[] = [];
      const missingS: number[] = [];
      for (let i = 0; i < 4; i++) {
        wrongS.push(await time(username));
        missingS.push(await time(`${tag}-ghost${i}`));
      }
      const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)]!;
      const wrong = median(wrongS);
      const missing = median(missingS);
      console.log(`sign-in timing: wrong password ${wrong.toFixed(0)}ms, missing user ${missing.toFixed(0)}ms (median of 4 interleaved tries each)`);
      expect(missing / wrong).toBeGreaterThan(0.5);
      expect(missing / wrong).toBeLessThan(2);
    }, 30_000);

    it('a 100k-iteration hash still signs in and is upgraded to 600k', async () => {
      header.ip = '10.0.0.3';
      const username = `${tag}-legacy`;
      const salt = crypto.getRandomValues(new Uint8Array(16));
      const key = await crypto.subtle.importKey('raw', new TextEncoder().encode('old-password'), 'PBKDF2', false, ['deriveBits']);
      const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 100_000 }, key, 256);
      const b64 = (b: ArrayBuffer | Uint8Array) => btoa(String.fromCharCode(...new Uint8Array(b)));
      const legacy = `pbkdf2$100000$${b64(salt)}$${b64(bits)}`;
      const s = await staffWith('admin', `t-${tag}-legacy`, [loc], username, legacy);
      expect(await pw.verifyPassword('old-password', legacy)).toBe(true);
      expect(pw.needsRehash(legacy)).toBe(true);
      expect((await signIn({ data: { username, password: 'old-password' } })).token).toBeTruthy();
      const after = (await zite.staff.findOne({ id: s.id }))!.passwordHash!;
      expect(after.startsWith('pbkdf2$600000$')).toBe(true);
      expect(pw.needsRehash(after)).toBe(false);
      expect((await signIn({ data: { username, password: 'old-password' } })).token).toBeTruthy();
    });
  });

  describe('leaks', () => {
    it('unit prices only for admin and keeper', async () => {
      const cat = (t: string) => (ops.getCatalog as unknown as Call)({ data: { token: t } });
      const pick = (rows: any[]) => rows.find(r => r.id === itemId);
      expect(pick(await cat(tokens.admin)).unitPrice).toBe(1234);
      expect(pick(await cat(tokens.keeper)).unitPrice).toBe(1234);
      expect(pick(await cat(tokens.branch)).unitPrice).toBeUndefined();
    });

    it('box recipients: name and role per destination only, no location lists', async () => {
      const farUser = await staffWith('branch', `t-${tag}-far`, [other]);
      const destUser = await staffWith('branch', `t-${tag}-dest`, [dest]);
      const r = await (ship.getShipping as unknown as Call)({ data: { token: tokens.admin, loc } });
      expect(Array.isArray(r.people)).toBe(false);
      for (const list of Object.values(r.people) as any[][]) for (const p of list) expect(Object.keys(p).sort()).toEqual(['id', 'name', 'role']);
      expect(r.people[dest].some((p: any) => p.id === destUser.id)).toBe(true);
      expect(r.people[dest].some((p: any) => p.id === farUser.id)).toBe(false);
    });
  });

  it('session cleanup removes only rows expired over 7 days ago', async () => {
    const old = await zite.sessions.create({ record: { token: `old-${tag}`, staffId: 'x', expiresAt: new Date(Date.now() - 8 * 864e5).toISOString() } });
    const recent = await zite.sessions.create({ record: { token: `recent-${tag}`, staffId: 'x', expiresAt: new Date(Date.now() - 864e5).toISOString() } });
    const code = await zite.otpCodes.create({ record: { phone: `0900${tag}`, code: 'x', expiresAt: new Date(Date.now() - 9 * 864e5).toISOString(), used: false, attempts: 0 } });
    await expect((arch.cleanupSessions as unknown as Call)({ data: { token: tokens.branch } })).rejects.toMatchObject({ code: 'FORBIDDEN' });
    const r = await (arch.cleanupSessions as unknown as Call)({ data: { token: tokens.admin } });
    expect(r.sessions).toBeGreaterThanOrEqual(1);
    expect(await zite.sessions.findOne({ id: old.id })).toBeUndefined();
    expect(await zite.otpCodes.findOne({ id: code.id })).toBeUndefined();
    expect(await zite.sessions.findOne({ id: recent.id })).toBeTruthy();
  });

  it('two copies of one supplier invoice sent at once: one lands, the other is a CONFLICT and leaves no stock', async () => {
    const supplierId = (await zite.suppliers.create({ record: { name: `${tag}-sup`, active: true } as never })).id;
    const send = () =>
      (inv.receiveInvoice as unknown as Call)({
        data: { token: tokens.admin, loc, supplierId, invoiceNo: `${tag}-INV`, invoiceDate: '2026-01-01', discount: 0, tax: 0, ocrUsed: false, files: [], lines: [{ itemId, invoiceName: 'x', batchNumber: `${tag}-inv`, expiryDate: '2099-01-01', count: 3, unitPrice: 10 }] },
      });
    const r = await Promise.allSettled([send(), send()]);
    expect(r.filter(x => x.status === 'fulfilled')).toHaveLength(1);
    const bad = r.find(x => x.status === 'rejected') as PromiseRejectedResult;
    expect(bad.reason.code).toBe('CONFLICT');
    const n = await getPool().query(`SELECT count(*)::int AS n FROM "Packages" WHERE "batchNumber" = $1`, [`${tag}-inv`.toUpperCase()]);
    expect(n.rows[0].n).toBe(3);
  });

  it('dashboard and stock count every package beyond 2000 (3000 at one location)', async () => {
    const batchId = (await zite.batches.create({ record: { itemId, batchNumber: `${tag}-big`, expiryDate: '2099-01-01', recalled: false } })).id;
    await getPool().query(
      `INSERT INTO "Packages" ("itemId", "batchId", "batchNumber", "expiryDate", "locationId", "status", "recallFlag")
       SELECT $1, $2, $3, CASE WHEN g <= 100 THEN '2000-01-01' ELSE '2099-01-01' END, $4, CASE WHEN g > 2950 THEN 'boxed' ELSE 'active' END, false FROM generate_series(1, 3000) g`,
      [itemId, batchId, `${tag}-big`, dest],
    );
    const d = await (ops.getDashboard as unknown as Call)({ data: { token: tokens.admin, loc: dest } });
    expect(d.active).toBe(2850);
    expect(d.expired).toBe(100);
    expect(d.boxed).toBe(50);
    expect(d.low.find((l: any) => l.id === itemId)?.have).toBe(2850);
    const stock = await (ops.getStock as unknown as Call)({ data: { token: tokens.admin, loc: dest } });
    const g = stock.find((x: any) => x.itemId === itemId);
    expect(g.total).toBe(3000);
    expect(g.usable).toBe(2850);
  }, 60_000);
});

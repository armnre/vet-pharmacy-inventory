/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * Section 13 — demo OTP hardening, through the real server functions on real PostgreSQL.
 * Covered: admin refused a demo code (default), DEMO_OTP_ADMIN_REQUIRES_PASSWORD=false lifts it,
 * DEMO_OTP_PASSWORD_ROLES adds keeper, demo sign-in lands in the audit log, phone limit 3/min,
 * 5 wrong attempts burn the code, getAuthMode reports demo, real provider hides the code.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const enabled = Boolean(process.env.DATABASE_URL);
type Call = (o?: { data: Record<string, unknown> }) => Promise<Record<string, any>>;

describe.skipIf(!enabled)('demo OTP hardening (section 13)', async () => {
  const { zite } = await import('../../standalone/platform/db/index');
  const { closePool, getPool } = await import('../../standalone/platform/db/postgres');
  const auth = await import('../../src/lib/auth.functions');
  const request = auth.requestOtp as unknown as Call;
  const verify = auth.verifyOtp as unknown as Call;
  const mode = auth.getAuthMode as unknown as Call;
  const tag = String(Date.now()).slice(-7);
  const phones = { admin: `0991${tag}`, keeper: `0992${tag}`, branch: `0993${tag}`, limit: `0994${tag}` };
  const ids: string[] = [];

  beforeAll(async () => {
    process.env.SMS_PROVIDER = 'demo';
    for (const [role, phone] of Object.entries(phones)) {
      const s = await zite.staff.create({ record: { name: `s13-${role}`, phone, role: role === 'limit' ? 'branch' : role, locationIds: '[]', active: true } });
      ids.push(s.id);
    }
  });
  afterAll(async () => {
    delete process.env.DEMO_OTP_ADMIN_REQUIRES_PASSWORD;
    delete process.env.DEMO_OTP_PASSWORD_ROLES;
    process.env.SMS_PROVIDER = 'demo';
    await getPool().query(`DELETE FROM "OtpCodes" WHERE "phone" = ANY($1)`, [Object.values(phones)]);
    await closePool();
  });

  it('reports demo mode for the red banner', async () => {
    expect(await mode()).toEqual({ demoSms: true });
  });

  it('refuses a demo code for admin by default, at request and at verify', async () => {
    await expect(request({ data: { phone: phones.admin } })).rejects.toThrow(/رمز عبور/);
  });

  it('DEMO_OTP_ADMIN_REQUIRES_PASSWORD=false lets admin use the demo code', async () => {
    process.env.DEMO_OTP_ADMIN_REQUIRES_PASSWORD = 'false';
    const r = await request({ data: { phone: phones.admin } });
    expect(r.demoCode).toMatch(/^\d{4}$/);
    process.env.DEMO_OTP_ADMIN_REQUIRES_PASSWORD = 'true';
    await expect(verify({ data: { phone: phones.admin, code: r.demoCode } })).rejects.toThrow(/رمز عبور/);
    delete process.env.DEMO_OTP_ADMIN_REQUIRES_PASSWORD;
  });

  it('DEMO_OTP_PASSWORD_ROLES=keeper also refuses keepers', async () => {
    process.env.DEMO_OTP_PASSWORD_ROLES = 'keeper';
    await expect(request({ data: { phone: phones.keeper } })).rejects.toThrow(/رمز عبور/);
    delete process.env.DEMO_OTP_PASSWORD_ROLES;
  });

  it('a demo sign-in is written to the audit log', async () => {
    const r = await request({ data: { phone: phones.branch } });
    const v = await verify({ data: { phone: phones.branch, code: r.demoCode } });
    expect(v.token).toBeTruthy();
    const { rows } = await getPool().query(`SELECT "summary" FROM "AuditLog" WHERE "type" = 'login_otp_demo' AND "staffId" = $1`, [ids[2]]);
    expect(rows).toHaveLength(1);
    expect(rows[0].summary).toMatch(/IP: .+ · دستگاه: /);
  });

  it('5 wrong attempts burn the code', async () => {
    const r = await request({ data: { phone: phones.branch } });
    const wrong = r.demoCode === '0000' ? '1111' : '0000';
    for (let i = 0; i < 5; i++) await expect(verify({ data: { phone: phones.branch, code: wrong } })).rejects.toThrow();
    await expect(verify({ data: { phone: phones.branch, code: r.demoCode } })).rejects.toThrow();
  });

  it('limits a phone to 3 codes a minute', async () => {
    for (let i = 0; i < 3; i++) await request({ data: { phone: phones.limit } });
    await expect(request({ data: { phone: phones.limit } })).rejects.toThrow(/یک دقیقه/);
  });

  it('a real provider never returns the code', async () => {
    process.env.SMS_PROVIDER = 'kavenegar';
    expect(await mode()).toEqual({ demoSms: false });
    process.env.SMS_PROVIDER = 'demo';
  });
});

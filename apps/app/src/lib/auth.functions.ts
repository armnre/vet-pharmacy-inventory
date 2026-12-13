import { z } from 'zod';
import { publicFn, ZiteError } from 'zitejs/start';
import { zite } from 'zitejs/db';
import { normDigits } from './jalali';
import { requireStaff } from './auth.server';

const tok = z.object({ token: z.string() });

export const listDemoUsers = publicFn({ method: 'GET', description: 'Lists demo staff accounts with their phone numbers for the demo sign-in screen' }).handler(
  async () => {
    const { records } = await zite.staff.findAll({ filters: { active: true }, limit: 50 });
    return records.map(s => ({ name: s.name ?? '', phone: s.phone ?? '', role: s.role ?? 'viewer' }));
  },
);

export const requestOtp = publicFn({ method: 'POST', description: 'Creates a demo SMS sign-in code for a staff phone number' })
  .validator(z.object({ phone: z.string().min(4) }))
  .handler(async ({ data }) => {
    const phone = normDigits(data.phone).replace(/\D/g, '');
    const staff = await zite.staff.findOne({ filters: { phone, active: true } });
    if (!staff) throw new ZiteError('NOT_FOUND', 'کاربری با این شماره ثبت نشده است');
    const code = String(Math.floor(1000 + Math.random() * 9000));
    await zite.otpCodes.create({
      record: { phone, code, expiresAt: new Date(Date.now() + 5 * 60_000).toISOString(), used: false },
    });
    // Demo mode: no SMS provider yet, so the code is returned to the screen.
    return { demoCode: code };
  });

export const verifyOtp = publicFn({ method: 'POST', description: 'Checks a demo sign-in code and opens a session' })
  .validator(z.object({ phone: z.string(), code: z.string() }))
  .handler(async ({ data }) => {
    const phone = normDigits(data.phone).replace(/\D/g, '');
    const code = normDigits(data.code);
    const { records } = await zite.otpCodes.findAll({ filters: { phone, code, used: false }, limit: 5 });
    const otp = records.find(r => r.expiresAt && Date.parse(r.expiresAt) > Date.now());
    if (!otp) throw new ZiteError('BAD_REQUEST', 'کد وارد‌شده نادرست یا منقضی است');
    const staff = await zite.staff.findOne({ filters: { phone, active: true } });
    if (!staff) throw new ZiteError('NOT_FOUND', 'کاربر پیدا نشد');
    const token = crypto.randomUUID() + crypto.randomUUID();
    await Promise.all([
      zite.otpCodes.update({ id: otp.id, record: { used: true } }),
      zite.sessions.create({
        record: { token, staffId: staff.id, expiresAt: new Date(Date.now() + 30 * 864e5).toISOString() },
      }),
    ]);
    return { token };
  });

export const getMe = publicFn({ method: 'GET', description: 'Returns the signed-in staff member, their role and allowed locations' })
  .validator(tok)
  .handler(async ({ data }) => {
    const { staff, allowed, locs } = await requireStaff(data.token);
    return {
      id: staff.id,
      name: staff.name,
      role: staff.role,
      allowed: allowed.map(l => ({ id: l.id, name: l.name, kind: l.kind, isCentral: l.isCentral, parentId: l.parentId })),
      locations: locs.filter(l => l.active).map(l => ({ id: l.id, name: l.name, kind: l.kind, isCentral: l.isCentral, parentId: l.parentId })),
    };
  });

export const signOut = publicFn({ method: 'POST', description: 'Ends the current session' })
  .validator(tok)
  .handler(async ({ data }) => {
    const s = await zite.sessions.findOne({ filters: { token: data.token } });
    if (s) await zite.sessions.delete({ id: s.id });
    return { ok: true };
  });

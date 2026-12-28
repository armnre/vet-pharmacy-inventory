import { z } from 'zod';
import { publicFn, ZiteError } from 'zitejs/start';
import { zite } from 'zitejs/db';
import { normDigits } from './jalali';
import { requireStaff } from './auth.server';
import { dummyHash, hashPassword, needsRehash, verifyPassword } from './password.server';
import { maybeCleanupExpiredAuth } from './sessions.server';
import { randomToken, sha256 } from './crypto.server';
import { demoPasswordRoles, getSmsProvider, isDemoSms } from './sms.server';
import { getRequestHeader } from '@tanstack/react-start/server';
import { clientIp } from './client-ip.server';

// Secondary limit per client IP. Many staff can share one office IP, so it is looser than the phone limit.
const IP_OTP_LIMIT = 10;
const IP_OTP_WINDOW_MS = 10 * 60_000;
// Codes per phone number in 10 minutes.
const PHONE_OTP_LIMIT = 5;
// Password sign-in: failed attempts allowed in 10 minutes, per username and per client IP.
const LOGIN_WINDOW_MS = 10 * 60_000;
const LOGIN_USER_LIMIT = 5;
const LOGIN_IP_LIMIT = 20;
// One message for every failure (wrong user, wrong password, locked) so nothing leaks.
const LOGIN_FAILED = 'ورود ناموفق بود. نام کاربری و رمز را بررسی کنید؛ اگر چند بار اشتباه زده‌اید، ۱۰ دقیقه بعد دوباره امتحان کنید';

async function openSession(staffId: string) {
  const token = randomToken();
  await zite.sessions.create({ record: { token: await sha256(token), staffId, expiresAt: new Date(Date.now() + 30 * 864e5).toISOString() } });
  return token;
}

function userAgent(): string {
  try {
    return (getRequestHeader('user-agent') ?? '').slice(0, 160) || 'unknown';
  } catch {
    return 'unknown';
  }
}

/** Audit-log row for a sign-in, with the real client IP and device (section 13). */
async function logLogin(staff: { id: string; name?: string | null }, type: string, label: string) {
  await zite.auditLog.create({
    record: { type, summary: `${label} · IP: ${clientIp()} · دستگاه: ${userAgent()}`, staffId: staff.id, staffName: staff.name ?? '', packageCount: 0 },
  });
}

/** Public: whether the demo SMS mode is on, so login and admin screens show the red banner. */
export const getAuthMode = publicFn({ method: 'GET', description: 'Tells the login screens whether demo SMS mode is active' }).handler(async () => ({
  demoSms: isDemoSms(),
}));

const tok = z.object({ token: z.string() });

export const passwordSignIn = publicFn({ method: 'POST', description: 'Signs a staff member in with username and password' })
  .validator(z.object({ username: z.string().min(1).max(100), password: z.string().min(1).max(200) }))
  .handler(async ({ data }) => {
    const username = data.username.trim().toLowerCase();
    const ip = clientIp();
    const since = new Date(Date.now() - LOGIN_WINDOW_MS).toISOString();
    const [counts, staff] = await Promise.all([
      zite.sql({
        query: `SELECT count(*) FILTER (WHERE "username" = $1)::int AS u, count(*) FILTER (WHERE "ip" = $2)::int AS i FROM "LoginAttempts" WHERE "success" = false AND "createdAt" > $3`,
        params: [username, ip, since],
      }),
      zite.staff.findOne({ filters: { username, active: true } }),
    ]);
    const c = (counts.rows[0] ?? {}) as { u?: number; i?: number };
    const locked = Number(c.u ?? 0) >= LOGIN_USER_LIMIT || (ip !== 'unknown' && Number(c.i ?? 0) >= LOGIN_IP_LIMIT);
    // Always run one full password check, so a missing user or a lock answers in the same time.
    const ok = await verifyPassword(data.password, !locked && staff?.passwordHash ? staff.passwordHash : await dummyHash());
    if (locked || !staff?.passwordHash || !ok) {
      await zite.loginAttempts.create({ record: { username, ip, success: false } });
      throw new ZiteError('UNAUTHORIZED', LOGIN_FAILED);
    }
    await zite.loginAttempts.create({ record: { username, ip, success: true } });
    if (needsRehash(staff.passwordHash)) await zite.staff.update({ id: staff.id, record: { passwordHash: await hashPassword(data.password) } });
    if (isDemoSms()) await logLogin(staff, 'login_password', 'ورود با رمز عبور');
    const token = await openSession(staff.id);
    await maybeCleanupExpiredAuth();
    return { token, role: staff.role };
  });

export const requestOtp = publicFn({ method: 'POST', description: 'Creates a demo SMS sign-in code for a staff phone number' })
  .validator(z.object({ phone: z.string().min(4) }))
  .handler(async ({ data }) => {
    const phone = normDigits(data.phone).replace(/\D/g, '');
    const recent = await zite.otpCodes.findAll({ filters: { phone }, sort: [{ field: 'createdAt', direction: 'desc' }], limit: PHONE_OTP_LIMIT });
    const oldest = recent.records[PHONE_OTP_LIMIT - 1];
    if (oldest && Date.now() - Date.parse(oldest.createdAt ?? '0') < IP_OTP_WINDOW_MS) {
      throw new ZiteError('RATE_LIMITED', 'برای این شماره کد زیادی درخواست شده؛ ۱۰ دقیقه بعد دوباره امتحان کنید');
    }
    const ip = clientIp();
    if (ip !== 'unknown') {
      const byIp = await zite.otpCodes.findAll({ filters: { ip } as never, sort: [{ field: 'createdAt', direction: 'desc' }], limit: IP_OTP_LIMIT });
      const oldestIp = byIp.records[IP_OTP_LIMIT - 1];
      if (oldestIp && Date.now() - Date.parse(oldestIp.createdAt ?? '0') < IP_OTP_WINDOW_MS) {
        throw new ZiteError('RATE_LIMITED', 'درخواست کد از این شبکه بیش از حد مجاز است؛ چند دقیقه دیگر تلاش کنید');
      }
    }
    const staff = await zite.staff.findOne({ filters: { phone, active: true } });
    if (staff && isDemoSms() && demoPasswordRoles().includes(staff.role ?? '')) {
      throw new ZiteError('FORBIDDEN', 'در حالت دمو، این حساب فقط با نام کاربری و رمز عبور وارد می‌شود');
    }
    const rnd = new Uint32Array(1);
    crypto.getRandomValues(rnd);
    const code = String(100000 + (rnd[0] % 900000));
    // A row is stored for unknown numbers too, so the limits and the answer are the same for every number.
    await zite.otpCodes.create({
      record: { phone, code: await sha256(`${phone}:${code}`), expiresAt: new Date(Date.now() + 5 * 60_000).toISOString(), used: false, attempts: 0, ip } as never,
    });
    if (!staff) return { demoCode: undefined };
    const sms = getSmsProvider();
    await sms.sendOtp(phone, code);
    // Demo provider: the code is returned (registered numbers only) so the login screen shows it.
    return { demoCode: sms.showsCodeOnScreen ? code : undefined };
  });

export const verifyOtp = publicFn({ method: 'POST', description: 'Checks a demo sign-in code and opens a session' })
  .validator(z.object({ phone: z.string(), code: z.string() }))
  .handler(async ({ data }) => {
    const phone = normDigits(data.phone).replace(/\D/g, '');
    const code = normDigits(data.code);
    const { records } = await zite.otpCodes.findAll({ filters: { phone, used: false }, sort: [{ field: 'createdAt', direction: 'desc' }], limit: 1 });
    const otp = records[0];
    if (!otp || !otp.expiresAt || Date.parse(otp.expiresAt) < Date.now()) throw new ZiteError('BAD_REQUEST', 'کد وارد‌شده نادرست یا منقضی است');
    if ((otp.attempts ?? 0) >= 5) throw new ZiteError('RATE_LIMITED', 'تعداد تلاش‌های اشتباه زیاد بود؛ کد جدید بگیرید');
    if (otp.code !== (await sha256(`${phone}:${code}`))) {
      const left = 4 - (otp.attempts ?? 0);
      await zite.otpCodes.update({ id: otp.id, record: { attempts: (otp.attempts ?? 0) + 1, used: left <= 0 } });
      throw new ZiteError('BAD_REQUEST', left > 0 ? `کد نادرست است (${left} تلاش باقی‌مانده)` : 'تعداد تلاش‌ها تمام شد؛ کد جدید بگیرید');
    }
    const staff = await zite.staff.findOne({ filters: { phone, active: true } });
    if (!staff) throw new ZiteError('BAD_REQUEST', 'کد وارد‌شده نادرست یا منقضی است');
    const demo = isDemoSms();
    if (demo && demoPasswordRoles().includes(staff.role ?? '')) throw new ZiteError('FORBIDDEN', 'در حالت دمو، این حساب فقط با رمز عبور وارد می‌شود');
    if (demo) await logLogin(staff, 'login_otp_demo', 'ورود با کد دمو');
    const [token] = await Promise.all([openSession(staff.id), zite.otpCodes.update({ id: otp.id, record: { used: true } })]);
    return { token };
  });

export const getMe = publicFn({ method: 'GET', description: 'Returns the signed-in staff member, their role and allowed locations' })
  .validator(tok)
  .handler(async ({ data }) => {
    const { staff, allowed, locs } = await requireStaff(data.token, { allowPendingPassword: true });
    return {
      id: staff.id,
      name: staff.name,
      role: staff.role,
      roleTitle: staff.roleTitle,
      canConsume: staff.canConsume,
      canRequest: staff.canRequest,
      permissions: staff.permissions,
      geoRequired: staff.geoRequired,
      attendanceTracked: staff.attendanceTracked,
      mustChangePassword: Boolean(staff.mustChangePassword),
      allowed: allowed.map(l => ({ id: l.id, name: l.name, kind: l.kind, isCentral: l.isCentral, parentId: l.parentId })),
      locations: locs.filter(l => l.active).map(l => ({ id: l.id, name: l.name, kind: l.kind, isCentral: l.isCentral, parentId: l.parentId })),
    };
  });

export const signOut = publicFn({ method: 'POST', description: 'Ends the current session' })
  .validator(tok)
  .handler(async ({ data }) => {
    const s = await zite.sessions.findOne({ filters: { token: await sha256(data.token) } });
    if (s) await zite.sessions.delete({ id: s.id });
    return { ok: true };
  });

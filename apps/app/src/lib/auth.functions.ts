import { z } from 'zod';
import { publicFn, ZiteError } from 'zitejs/start';
import { zite } from 'zitejs/db';
import { normDigits } from './jalali';
import { requireStaff } from './auth.server';
import { verifyPassword } from './password.server';
import { randomToken, sha256 } from './crypto.server';
import { demoPasswordRoles, getSmsProvider, isDemoSms } from './sms.server';
import { getRequestHeader } from '@tanstack/react-start/server';
import { clientIp } from './client-ip.server';

// Secondary limit per client IP. Many staff can share one office IP, so it is looser than the phone limit.
const IP_OTP_LIMIT = 10;
const IP_OTP_WINDOW_MS = 10 * 60_000;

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
    const staff = await zite.staff.findOne({ filters: { username, active: true } });
    const ok = staff?.passwordHash ? await verifyPassword(data.password, staff.passwordHash) : false;
    if (!staff || !ok) throw new ZiteError('UNAUTHORIZED', 'نام کاربری یا رمز عبور نادرست است');
    if (isDemoSms()) await logLogin(staff, 'login_password', 'ورود با رمز عبور');
    const token = await openSession(staff.id);
    return { token, role: staff.role };
  });

export const requestOtp = publicFn({ method: 'POST', description: 'Creates a demo SMS sign-in code for a staff phone number' })
  .validator(z.object({ phone: z.string().min(4) }))
  .handler(async ({ data }) => {
    const phone = normDigits(data.phone).replace(/\D/g, '');
    const staff = await zite.staff.findOne({ filters: { phone, active: true } });
    if (!staff) throw new ZiteError('NOT_FOUND', 'کاربری با این شماره ثبت نشده است');
    if (isDemoSms() && demoPasswordRoles().includes(staff.role ?? '')) {
      throw new ZiteError('FORBIDDEN', 'در حالت دمو، این حساب فقط با نام کاربری و رمز عبور وارد می‌شود');
    }
    const recent = await zite.otpCodes.findAll({ filters: { phone }, sort: [{ field: 'createdAt', direction: 'desc' }], limit: 3 });
    if (recent.records.length >= 3 && Date.now() - Date.parse(recent.records[2].createdAt ?? '0') < 60_000) {
      throw new ZiteError('RATE_LIMITED', 'درخواست کد بیش از حد مجاز است؛ یک دقیقه دیگر تلاش کنید');
    }
    const ip = clientIp();
    if (ip !== 'unknown') {
      const byIp = await zite.otpCodes.findAll({ filters: { ip } as never, sort: [{ field: 'createdAt', direction: 'desc' }], limit: IP_OTP_LIMIT });
      const oldest = byIp.records[IP_OTP_LIMIT - 1];
      if (oldest && Date.now() - Date.parse(oldest.createdAt ?? '0') < IP_OTP_WINDOW_MS) {
        throw new ZiteError('RATE_LIMITED', 'درخواست کد از این شبکه بیش از حد مجاز است؛ چند دقیقه دیگر تلاش کنید');
      }
    }
    const rnd = new Uint32Array(1);
    crypto.getRandomValues(rnd);
    const code = String(1000 + (rnd[0] % 9000));
    await zite.otpCodes.create({
      record: { phone, code: await sha256(`${phone}:${code}`), expiresAt: new Date(Date.now() + 5 * 60_000).toISOString(), used: false, attempts: 0, ip } as never,
    });
    const sms = getSmsProvider();
    await sms.sendOtp(phone, code);
    // Demo provider: the code is returned so the login screen shows it.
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
    if (!staff) throw new ZiteError('NOT_FOUND', 'کاربر پیدا نشد');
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
      geoRequired: staff.geoRequired,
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

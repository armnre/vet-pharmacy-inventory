/**
 * SMS adapter. SMS_PROVIDER (secret ZITE_SMS_PROVIDER) picks the provider:
 *  - "demo" (default): nothing is sent; the code is returned so the login screen shows it.
 *  - any real provider: implement it below; the code is then never returned to the browser.
 */
export interface SmsProvider {
  readonly id: string;
  /** True when the code should be shown on screen (demo only). */
  readonly showsCodeOnScreen: boolean;
  sendOtp(phone: string, code: string): Promise<void>;
}

class DemoSmsProvider implements SmsProvider {
  readonly id = 'demo';
  readonly showsCodeOnScreen = true;
  async sendOtp() {}
}

class KavenegarSmsProvider implements SmsProvider {
  readonly id = 'kavenegar';
  readonly showsCodeOnScreen = false;
  async sendOtp(phone: string, code: string) {
    const key = process.env.KAVENEGAR_API_KEY || process.env.ZITE_KAVENEGAR_API_KEY;
    const template = process.env.KAVENEGAR_TEMPLATE || process.env.ZITE_KAVENEGAR_TEMPLATE || 'verify';
    if (!key) throw new Error('Kavenegar API key is not configured');
    const url = `https://api.kavenegar.com/v1/${key}/verify/lookup.json?receptor=${encodeURIComponent(phone)}&token=${encodeURIComponent(code)}&template=${encodeURIComponent(template)}`;
    const res = await fetch(url);
    if (!res.ok) throw new Error(`Kavenegar failed: ${res.status}`);
  }
}

export function getSmsProvider(): SmsProvider {
  const id = (process.env.SMS_PROVIDER || process.env.ZITE_SMS_PROVIDER || 'demo').toLowerCase();
  if (id === 'kavenegar') return new KavenegarSmsProvider();
  return new DemoSmsProvider();
}

/** True while the demo provider is active (codes shown on screen). */
export function isDemoSms(): boolean {
  return getSmsProvider().showsCodeOnScreen;
}

/**
 * Roles that may not sign in with a demo code (section 13). DEMO_OTP_ADMIN_REQUIRES_PASSWORD
 * (default true) covers admins; DEMO_OTP_PASSWORD_ROLES adds more, e.g. "admin,keeper".
 */
export function demoPasswordRoles(): string[] {
  const env = (k: string) => process.env[k] ?? process.env[`ZITE_${k}`];
  const adminNeeds = (env('DEMO_OTP_ADMIN_REQUIRES_PASSWORD') ?? 'true').toLowerCase() !== 'false';
  const extra = (env('DEMO_OTP_PASSWORD_ROLES') ?? '').split(',').map(r => r.trim()).filter(Boolean);
  return [...new Set([...(adminNeeds ? ['admin'] : []), ...extra])];
}

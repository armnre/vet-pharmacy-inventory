// Fail-closed start in production: refuse to start with settings that would silently weaken security.
const MIN_QR_SECRET = 32;
const SMS_PROVIDERS = ['demo', 'kavenegar'];

/** Returns a list of problems (Persian + variable name). Empty = fine. Only NODE_ENV=production is checked. */
export function productionEnvProblems(env = process.env) {
  if ((env.NODE_ENV || '').toLowerCase() !== 'production') return [];
  const problems = [];
  const qr = env.QR_SECRET || env.ZITE_QR_SECRET || '';
  if (!qr) problems.push('QR_SECRET تنظیم نشده است (حداقل ۳۲ کاراکتر تصادفی لازم است)');
  else if (qr.length < MIN_QR_SECRET) problems.push(`QR_SECRET کوتاه است (${qr.length} کاراکتر؛ حداقل ${MIN_QR_SECRET})`);
  const sms = (env.SMS_PROVIDER || env.ZITE_SMS_PROVIDER || '').toLowerCase();
  if (!sms) problems.push('SMS_PROVIDER تنظیم نشده است؛ صریحاً demo یا kavenegar بگذارید');
  else if (!SMS_PROVIDERS.includes(sms)) problems.push(`SMS_PROVIDER نامعتبر است: «${sms}» (فقط demo یا kavenegar)`);
  return problems;
}

export function assertProductionEnv(env = process.env) {
  const problems = productionEnvProblems(env);
  if (problems.length) {
    throw new Error(`شروع برنامه متوقف شد — تنظیمات محیط تولید ناقص است:\n - ${problems.join('\n - ')}\nفایل env سایت را اصلاح کنید (docs/DEPLOY.md).`);
  }
}

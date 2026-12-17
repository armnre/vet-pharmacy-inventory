import { describe, expect, it } from 'vitest';
import { assertProductionEnv, productionEnvProblems } from '../../server/env-check.mjs';

const good = { NODE_ENV: 'production', QR_SECRET: 'a'.repeat(64), SMS_PROVIDER: 'demo' };

describe('fail-closed production start', () => {
  it('accepts a complete production env', () => {
    expect(productionEnvProblems(good)).toEqual([]);
    expect(() => assertProductionEnv(good)).not.toThrow();
  });
  it('refuses a missing or short QR_SECRET', () => {
    expect(() => assertProductionEnv({ ...good, QR_SECRET: '' })).toThrow(/QR_SECRET/);
    expect(() => assertProductionEnv({ ...good, QR_SECRET: 'x'.repeat(31) })).toThrow(/QR_SECRET/);
  });
  it('refuses a missing or unknown SMS_PROVIDER', () => {
    expect(() => assertProductionEnv({ ...good, SMS_PROVIDER: '' })).toThrow(/SMS_PROVIDER/);
    expect(() => assertProductionEnv({ ...good, SMS_PROVIDER: 'other' })).toThrow(/SMS_PROVIDER/);
  });
  it('checks nothing outside production', () => {
    expect(productionEnvProblems({ NODE_ENV: 'development' })).toEqual([]);
  });
});

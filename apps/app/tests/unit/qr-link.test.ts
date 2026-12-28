import { afterEach, describe, expect, it } from 'vitest';
import { qrPayload, signCode, unwrapQrPayload, verifyCode } from '../../src/lib/qr.server';

describe('QR payloads — aligned payload only, legacy /q/<code> labels still verify', () => {
  afterEach(() => {
    delete process.env.PUBLIC_BASE_URL;
    delete process.env.QR_REQUIRE_SIGNED;
  });

  it('always prints the short signed code, even when PUBLIC_BASE_URL is set', async () => {
    expect(await qrPayload('PK-ABCDEFGHJKLMNPQR')).toBe('PK-ABCDEFGHJKLMNPQR');
    process.env.PUBLIC_BASE_URL = 'https://inventory.paramistech.ir';
    expect(await qrPayload('PK-ABCDEFGHJKLMNPQR')).toBe('PK-ABCDEFGHJKLMNPQR');
    const signed = await signCode('B-abc-123', 'k1');
    expect(await qrPayload(signed)).toBe(signed);
  });

  it('unwraps /q/<code> links (with optional slash, query or hash) printed by older versions', () => {
    expect(unwrapQrPayload('https://inventory.paramistech.ir/q/PK-ABCDEFGHJKLMNPQR')).toBe('PK-ABCDEFGHJKLMNPQR');
    expect(unwrapQrPayload('https://inventory.paramistech.ir/q/PK-ABCDEFGHJKLMNPQR/?utm=1')).toBe('PK-ABCDEFGHJKLMNPQR');
    expect(unwrapQrPayload('http://127.0.0.1:3000/q/B-x.K7QX')).toBe('B-x.K7QX');
    expect(unwrapQrPayload('PK-ABCDEFGHJKLMNPQR')).toBe('PK-ABCDEFGHJKLMNPQR');
    expect(unwrapQrPayload('https://evil.example/other/PK-ABCDEFGHJKLMNPQR')).toBe('https://evil.example/other/PK-ABCDEFGHJKLMNPQR');
  });

  it('verifies codes scanned from a legacy link-style QR exactly like the short code', async () => {
    process.env.QR_REQUIRE_SIGNED = 'true';
    expect(await verifyCode('https://inventory.paramistech.ir/q/PK-ABCDEFGHJKLMNPQR')).toBe('PK-ABCDEFGHJKLMNPQR');
    const signed = await signCode('B-aB12cd-34', 'k1');
    expect(await verifyCode(`https://inventory.paramistech.ir/q/${encodeURIComponent(signed)}`, 'k1')).toBe('B-aB12cd-34');
    // A forged signed code inside a link is still refused.
    await expect(verifyCode(`https://inventory.paramistech.ir/q/${signed.replace('aB12', 'aB13')}`, 'k1')).rejects.toThrow();
    // A bare serial hidden in a link stays refused in strict mode.
    await expect(verifyCode('https://inventory.paramistech.ir/q/P-7')).rejects.toThrow();
  });
});

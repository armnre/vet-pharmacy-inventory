import { describe, expect, it, afterEach } from 'vitest';
import { signCode, verifyCode } from '../../src/lib/qr.server';
import { bareCode, parseBox, parseSerial } from '../../src/lib/inventory.server';

describe('signed QR codes (B10/B11)', () => {
  afterEach(() => {
    delete process.env.QR_REQUIRE_SIGNED;
  });
  it('round-trips a signed code', async () => {
    const signed = await signCode('P-42', 'k1');
    expect(signed).toMatch(/^P-42\.[A-Z2-9]{8}$/);
    expect(await verifyCode(signed, 'k1')).toBe('P-42');
    expect(await verifyCode(signed.toLowerCase(), 'k1')).toBe('P-42');
  });
  it('rejects a forged or re-numbered label', async () => {
    const signed = await signCode('P-42', 'k1');
    await expect(verifyCode(signed.replace('P-42', 'P-43'), 'k1')).rejects.toThrow();
    await expect(verifyCode(signed, 'other-secret')).rejects.toThrow();
  });
  it('allows hand-typed codes unless QR_REQUIRE_SIGNED=true', async () => {
    expect(await verifyCode('p-7', 'k1')).toBe('P-7');
    process.env.QR_REQUIRE_SIGNED = 'true';
    await expect(verifyCode('P-7', 'k1')).rejects.toThrow();
  });
  it('parses serials and boxes with or without signature', () => {
    expect(parseSerial('P-12.ABCDEFGH')).toBe(12);
    expect(parseSerial('۱۲')).toBe(12);
    expect(parseBox('box-9.ABCDEFGH')).toBe(9);
    expect(bareCode(' b-lot1.xyz ')).toBe('B-LOT1');
    expect(parseSerial('X-1')).toBeNull();
  });
});

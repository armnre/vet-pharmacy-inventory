import { describe, expect, it, afterEach } from 'vitest';
import { controlOf, newPublicId, signCode, verifyCode } from '../../src/lib/qr.server';
import { bareCode, labelOf, parseBox, parseSerial } from '../../src/lib/inventory.server';

describe('signed QR codes (B10/B11)', () => {
  afterEach(() => {
    delete process.env.QR_REQUIRE_SIGNED;
  });
  it('round-trips a signed code', async () => {
    const signed = await signCode('BOX-42', 'k1');
    expect(signed).toMatch(/^BOX-42\.[A-Z2-9]{8}$/);
    expect(await verifyCode(signed, 'k1')).toBe('BOX-42');
    expect(await verifyCode(signed.toLowerCase(), 'k1')).toBe('BOX-42');
  });
  it('rejects a forged or re-numbered label', async () => {
    const signed = await signCode('P-42', 'k1');
    await expect(verifyCode(signed.replace('P-42', 'P-43'), 'k1')).rejects.toThrow();
    await expect(verifyCode(signed, 'other-secret')).rejects.toThrow();
  });
  it('strict mode (production default): bare serials are refused, serial + control code is accepted', async () => {
    process.env.QR_REQUIRE_SIGNED = 'true';
    await expect(verifyCode('P-7', 'k1')).rejects.toThrow();
    await expect(verifyCode('7', 'k1')).rejects.toThrow();
    const ctl = await controlOf('P-7', 'k1');
    expect(ctl).toMatch(/^[A-Z2-9]{4}$/);
    expect(await verifyCode(`p-7-${ctl.toLowerCase()}`, 'k1')).toBe('P-7');
    const wrong = ctl === 'AAAA' ? 'BBBB' : 'AAAA';
    await expect(verifyCode(`P-7-${wrong}`, 'k1')).rejects.toThrow(/کنترلی/);
    // Re-using P-7's control code on P-8 fails.
    await expect(verifyCode(`P-8-${ctl}`, 'k1')).rejects.toThrow();
  });
  it('non-strict mode still accepts a bare serial (development only)', async () => {
    expect(await verifyCode('p-7', 'k1')).toBe('P-7');
  });
  it('public ids are 16 random characters and accepted as package QR', async () => {
    process.env.QR_REQUIRE_SIGNED = 'true';
    const ids = new Set(Array.from({ length: 2000 }, newPublicId));
    expect(ids.size).toBe(2000);
    const id = [...ids][0];
    expect(id).toMatch(/^[A-Z2-9]{16}$/);
    expect(await verifyCode(`pk-${id.toLowerCase()}`, 'k1')).toBe(`PK-${id}`);
    await expect(verifyCode('PK-SHORT', 'k1')).rejects.toThrow();
  });
  it('batch QR keeps the batch id case and is signed', async () => {
    const signed = await signCode('B-aB12cd-34', 'k1');
    expect(await verifyCode(signed, 'k1')).toBe('B-aB12cd-34');
    await expect(verifyCode(signed.replace('aB12', 'aB13'), 'k1')).rejects.toThrow();
  });
  it('package labels print PK-<publicId>, the display serial and the hand-typing code', async () => {
    const l = await labelOf({ serialNo: 12, publicId: 'ABCDEFGHJKLMNPQR' });
    expect(l.qr).toBe('PK-ABCDEFGHJKLMNPQR');
    expect(l.serial).toBe('P-12');
    expect(l.manual).toMatch(/^P-12-[A-Z2-9]{4}$/);
    expect(await verifyCode(l.manual)).toBe('P-12');
  });
  it('parses serials and boxes with or without signature', () => {
    expect(parseSerial('P-12.ABCDEFGH')).toBe(12);
    expect(parseSerial('۱۲')).toBe(12);
    expect(parseBox('box-9.ABCDEFGH')).toBe(9);
    expect(bareCode(' b-lot1.xyz ')).toBe('B-LOT1');
    expect(parseSerial('X-1')).toBeNull();
  });
});

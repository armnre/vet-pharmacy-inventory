import { afterEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({ qrAsLink: false }));
vi.mock('../../src/lib/settings.server', () => ({
  getSettings: async () => ({ qrAsLink: state.qrAsLink }),
}));

import { publicBaseUrl, qrPayload, signCode, unwrapQrPayload, verifyCode } from '../../src/lib/qr.server';

describe('A5 — link-style QR payloads', () => {
  afterEach(() => {
    delete process.env.PUBLIC_BASE_URL;
    state.qrAsLink = false;
  });

  it('keeps the short code by default and when PUBLIC_BASE_URL is unset', async () => {
    expect(await qrPayload('PK-ABCDEFGHJKLMNPQR')).toBe('PK-ABCDEFGHJKLMNPQR');
    process.env.PUBLIC_BASE_URL = 'https://inventory.paramistech.ir';
    expect(await qrPayload('PK-ABCDEFGHJKLMNPQR')).toBe('PK-ABCDEFGHJKLMNPQR');
  });

  it('prints <PUBLIC_BASE_URL>/q/<code> when the setting is on', async () => {
    process.env.PUBLIC_BASE_URL = 'https://inventory.paramistech.ir/';
    state.qrAsLink = true;
    expect(await qrPayload('PK-ABCDEFGHJKLMNPQR')).toBe('https://inventory.paramistech.ir/q/PK-ABCDEFGHJKLMNPQR');
    const signed = await signCode('B-abc-123', 'k1');
    expect(await qrPayload(signed)).toBe(`https://inventory.paramistech.ir/q/${encodeURIComponent(signed)}`);
  });

  it('accepts only a bare http(s) origin as base URL', () => {
    process.env.PUBLIC_BASE_URL = 'javascript:alert(1)';
    expect(publicBaseUrl()).toBe('');
    process.env.PUBLIC_BASE_URL = 'https://host.example/path';
    expect(publicBaseUrl()).toBe('');
    process.env.PUBLIC_BASE_URL = 'http://192.168.1.10:8080///';
    expect(publicBaseUrl()).toBe('http://192.168.1.10:8080');
  });

  it('unwraps /q/<code> links (with optional slash, query or hash) and leaves other codes alone', () => {
    expect(unwrapQrPayload('https://inventory.paramistech.ir/q/PK-ABCDEFGHJKLMNPQR')).toBe('PK-ABCDEFGHJKLMNPQR');
    expect(unwrapQrPayload('https://inventory.paramistech.ir/q/PK-ABCDEFGHJKLMNPQR/?utm=1')).toBe('PK-ABCDEFGHJKLMNPQR');
    expect(unwrapQrPayload('http://127.0.0.1:3000/q/B-x.K7QX')).toBe('B-x.K7QX');
    expect(unwrapQrPayload('PK-ABCDEFGHJKLMNPQR')).toBe('PK-ABCDEFGHJKLMNPQR');
    expect(unwrapQrPayload('https://evil.example/other/PK-ABCDEFGHJKLMNPQR')).toBe('https://evil.example/other/PK-ABCDEFGHJKLMNPQR');
  });

  it('verifies codes scanned from a link-style QR exactly like the short code', async () => {
    process.env.QR_REQUIRE_SIGNED = 'true';
    try {
      expect(await verifyCode('https://inventory.paramistech.ir/q/PK-ABCDEFGHJKLMNPQR')).toBe('PK-ABCDEFGHJKLMNPQR');
      const signed = await signCode('B-aB12cd-34', 'k1');
      expect(await verifyCode(`https://inventory.paramistech.ir/q/${encodeURIComponent(signed)}`, 'k1')).toBe('B-aB12cd-34');
      // A forged signed code inside a link is still refused.
      await expect(verifyCode(`https://inventory.paramistech.ir/q/${signed.replace('aB12', 'aB13')}`, 'k1')).rejects.toThrow();
      // A bare serial hidden in a link stays refused in strict mode.
      await expect(verifyCode('https://inventory.paramistech.ir/q/P-7')).rejects.toThrow();
    } finally {
      delete process.env.QR_REQUIRE_SIGNED;
    }
  });
});

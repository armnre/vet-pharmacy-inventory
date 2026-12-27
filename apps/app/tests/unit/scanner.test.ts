import { describe, expect, it } from 'vitest';
import { cameraErrorText, isInAppBrowser } from '../../src/components/CameraScanner';
import { ReaderLoadError } from '../../src/components/qr-detector';

const err = (name: string) => Object.assign(new Error(name), { name });
describe('scanner errors', () => {
  it('explains each failure in Persian', () => {
    expect(cameraErrorText(err('NotAllowedError'))).toContain('اجازه دوربین');
    expect(cameraErrorText(err('NotFoundError'))).toContain('پیدا نشد');
    expect(cameraErrorText(err('NotReadableError'))).toContain('برنامه دیگری');
    expect(cameraErrorText(err('insecure'))).toContain('https');
    expect(cameraErrorText(new ReaderLoadError('timeout'))).toContain('بارگذاری نشد');
  });
  it('detects in-app browsers', () => {
    expect(isInAppBrowser('Mozilla/5.0 (Linux; Android 13; wv) Telegram-Android/10')).toBe(true);
    expect(isInAppBrowser('Mozilla/5.0 (iPhone) Eitaa/1.0')).toBe(true);
    expect(isInAppBrowser('Mozilla/5.0 (Linux; Android 13) Bale/2.1')).toBe(true);
    expect(isInAppBrowser('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0) Instagram 300.0')).toBe(true);
    expect(isInAppBrowser('Mozilla/5.0 (iPhone) Version/17 Mobile Safari/604.1')).toBe(false);
    expect(isInAppBrowser('Mozilla/5.0 (Linux; Android 14; Pixel 8) Chrome/159.0 Mobile Safari/537.36')).toBe(false);
  });
});

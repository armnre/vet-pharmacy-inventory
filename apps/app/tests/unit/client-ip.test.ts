import { describe, expect, it } from 'vitest';
import { createClientIpResolver } from '../../server/client-ip.mjs';

const env = { TRUSTED_PROXY_CIDRS: '127.0.0.1/32,::1/128', TRUSTED_PROXY_HEADER: 'X-Real-IP' };

describe('client IP behind trusted proxy', () => {
  const ip = createClientIpResolver(env);
  it('uses the header only from a trusted peer', () => {
    expect(ip('127.0.0.1', { 'x-real-ip': '5.6.7.8' })).toBe('5.6.7.8');
    expect(ip('::ffff:127.0.0.1', { 'x-real-ip': '5.6.7.8' })).toBe('5.6.7.8');
  });
  it('ignores a spoofed header from an untrusted peer (e.g. a CDN IP hitting Node directly)', () => {
    expect(ip('185.143.233.10', { 'x-real-ip': '1.1.1.1' })).toBe('185.143.233.10');
  });
  it('falls back to the peer when the header is garbage', () => {
    expect(ip('127.0.0.1', { 'x-real-ip': 'evil' })).toBe('127.0.0.1');
  });
  it('trusts nothing without configuration', () => {
    expect(createClientIpResolver({})('127.0.0.1', { 'x-real-ip': '5.6.7.8' })).toBe('127.0.0.1');
  });
});

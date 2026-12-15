import { getRequestHeader } from '@tanstack/react-start/server';

/** The client IP the Node entry resolved from the trusted proxy chain ('unknown' outside a request). */
export function clientIp(): string {
  try {
    return getRequestHeader('x-vetpharm-client-ip') || getRequestHeader('cf-connecting-ip') || 'unknown';
  } catch {
    return 'unknown';
  }
}

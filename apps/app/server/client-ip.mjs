// Resolves the real client IP. Only a request whose TCP peer is inside TRUSTED_PROXY_CIDRS
// may name the client through TRUSTED_PROXY_HEADER; anything else is the peer address itself.
// Behind our nginx vhost the peer is 127.0.0.1 and nginx already resolved the CDN chain.
import net from 'node:net';

function parseCidrs(raw) {
  const list = new net.BlockList();
  for (const part of (raw || '').split(',').map(s => s.trim()).filter(Boolean)) {
    const [addr, bits] = part.split('/');
    const type = net.isIPv6(addr) ? 'ipv6' : 'ipv4';
    if (!net.isIP(addr)) continue;
    list.addSubnet(addr, Number(bits ?? (type === 'ipv6' ? 128 : 32)), type);
  }
  return list;
}

const strip = ip => (ip || '').replace(/^::ffff:/, '');

export function createClientIpResolver(env = process.env) {
  const trusted = parseCidrs(env.TRUSTED_PROXY_CIDRS);
  const header = (env.TRUSTED_PROXY_HEADER || '').toLowerCase();
  return (peer, headers) => {
    const p = strip(peer);
    const isTrusted = header && net.isIP(p) && trusted.check(p, net.isIPv6(p) ? 'ipv6' : 'ipv4');
    if (isTrusted) {
      const v = headers[header];
      const first = strip(String(Array.isArray(v) ? v[0] : v ?? '').split(',')[0].trim());
      if (net.isIP(first)) return first;
    }
    return p || 'unknown';
  };
}

export const CLIENT_IP_HEADER = 'x-vetpharm-client-ip';

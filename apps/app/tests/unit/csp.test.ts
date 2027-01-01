import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const app = resolve(__dirname, '../..');
const repo = process.env.REPO_ROOT ? resolve(process.env.REPO_ROOT) : resolve(app, '../..');
const CONFIGS = [
  resolve(repo, 'deploy/shared-server/vetpharm.conf.tpl'),
  resolve(app, 'deploy/nginx/vet-pharmacy-common.conf'),
];

function csp(file: string) {
  const m = /Content-Security-Policy "([^"]+)"/.exec(readFileSync(file, 'utf8'));
  if (!m) throw new Error(`no CSP in ${file}`);
  return Object.fromEntries(m[1].split(';').map(d => d.trim().split(/\s+/)).filter(d => d[0]).map(([k, ...v]) => [k, v]));
}

describe.each(CONFIGS.filter(existsSync))('nginx CSP for the QR reader: %s', file => {
  it("script-src allows 'wasm-unsafe-eval' (needed to compile the bundled QR reader)", () => {
    expect(csp(file)['script-src']).toContain("'wasm-unsafe-eval'");
  });
  it("connect-src is only 'self' (no CDN, no outside service)", () => {
    expect(csp(file)['connect-src']).toEqual(["'self'"]);
  });
  it("worker-src allows 'self' blob: and media-src allows camera streams", () => {
    const c = csp(file);
    expect(c['worker-src']).toEqual(["'self'", 'blob:']);
    expect(c['media-src']).toEqual(["'self'", 'blob:']);
    expect(c['frame-ancestors']).toEqual(["'none'"]);
  });
  it('Permissions-Policy opens the camera for self and nothing else', () => {
    const pp = /add_header Permissions-Policy "([^"]+)"/.exec(readFileSync(file, 'utf8'));
    expect(pp, 'Permissions-Policy header').toBeTruthy();
    expect(pp![1]).toMatch(/camera=\(self\)/);
    expect(pp![1]).not.toMatch(/camera=\*/);
  });
  it('serves .wasm as application/wasm only inside a wasm-only location', () => {
    const conf = readFileSync(file, 'utf8');
    const block = /location ~\* \\\.wasm\$ \{([\s\S]*?)\n\s*\}/.exec(conf);
    expect(block, 'location ~* \\.wasm$ block').toBeTruthy();
    expect(block![1]).toMatch(/types \{ application\/wasm wasm; \}/);
    // a types{} outside that block would replace every other MIME type
    expect(conf.replace(block![0], '')).not.toMatch(/\btypes \{/);
  });
});

it('both deploy configs exist in the repo', () => {
  expect(CONFIGS.filter(existsSync)).toHaveLength(CONFIGS.length);
});

it('the self-hosted Node server serves .wasm as application/wasm', () => {
  expect(readFileSync(join(app, 'server/index.mjs'), 'utf8')).toMatch(/'\.wasm': 'application\/wasm'/);
});

// Hosts that appear only as XML namespaces / doc links inside libraries (never requested).
// seroval (1.9.4, pulled by the standalone lockfile) puts "https://seroval.pages.dev/docs/errors/<code>" inside its
// error-message strings only; nothing fetches it.
const INERT = /^(www\.w3\.org|schemas\.(openxmlformats|microsoft)\.org|schemas\.microsoft\.com|purl\.(org|oclc\.org)|openoffice\.org|docs\.oasis-open\.org|json-schema\.org|react\.dev|radix-ui\.com|leafletjs\.com|sheetjs\.openxmlformats\.org|macVmlSchemaUri|localhost|seroval\.pages\.dev)$/;
const dist = join(app, 'dist/client');
const files = (d: string): string[] => readdirSync(d).flatMap(f => (statSync(join(d, f)).isDirectory() ? files(join(d, f)) : [join(d, f)]));

describe.skipIf(!existsSync(dist))('production bundle (run after `npm run build:node`)', () => {
  it('contains the QR reader wasm locally', () => {
    expect(files(dist).some(f => f.endsWith('.wasm'))).toBe(true);
  });
  it('ships the pure-JS jsQR fallback in the client bundle (works without wasm)', () => {
    const js = files(dist).filter(f => f.endsWith('.js'));
    expect(js.some(f => readFileSync(f, 'utf8').includes('attemptBoth'))).toBe(true);
  });
  it('does not reference any CDN or external script origin', () => {
    for (const f of files(dist).filter(f => /\.(js|css|html)$/.test(f))) {
      const text = readFileSync(f, 'utf8');
      expect(text, f).not.toMatch(/cdn\.jsdelivr\.net|unpkg\.com|cdnjs\.cloudflare\.com|fastly\.jsdelivr\.net/);
    }
  });
  it('contains no outside URL the app could fetch', () => {
    const hosts = new Set<string>();
    for (const f of files(dist).filter(f => /\.(js|css|html)$/.test(f))) {
      for (const m of readFileSync(f, 'utf8').matchAll(/https?:\/\/([a-zA-Z0-9.-]+)/g)) if (!INERT.test(m[1])) hosts.add(m[1]);
    }
    // map tiles are images (img-src), configured per server; everything else must be absent
    hosts.delete('tile.openstreetmap.org');
    expect([...hosts]).toEqual([]);
  });
});

/**
 * Standalone build for a Node server (Ubuntu), without the Zite platform.
 * `npm run build:node` → dist/ (client assets + server/server.js), served by server/index.mjs.
 */
import path from 'node:path';
import { execSync } from 'node:child_process';
import { defineConfig, type Plugin } from 'vite';
import { tanstackStart } from '@tanstack/react-start/plugin/vite';
import viteReact from '@vitejs/plugin-react';

const src = (p: string) => path.resolve(__dirname, p);

/** A7: build identity baked into the bundle and reported by /api/health (verify.sh compares it with main). */
// A release built on the server has no .git inside it (deploy/native/build.sh rsyncs apps/app out of the repo), so
// build.sh passes the repo commit in BUILD_COMMIT; the git fallback covers local builds.
const buildCommit = (() => {
  const fromEnv = process.env.BUILD_COMMIT?.trim();
  if (fromEnv) return fromEnv;
  try {
    return execSync('git rev-parse --short=12 HEAD', { cwd: __dirname, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim() || 'unknown';
  } catch {
    return 'unknown';
  }
})();
const buildTime = new Date().toISOString();

/** `publicFn({ method, description })` → TanStack's `createServerFn({ method, description })`. */
function publicFnToCreateServerFn(): Plugin {
  return {
    name: 'standalone:public-fn',
    enforce: 'pre',
    transform(code, id) {
      if (!/\/src\/.*\.(ts|tsx)$/.test(id.split('?')[0]) || !code.includes("from 'zitejs/start'")) return null;
      const out = code.replace(/import \{([^}]*)\} from 'zitejs\/start';/, (_m, names: string) => {
        const list = names.split(',').map(s => s.trim()).filter(Boolean);
        const rest = list.filter(n => n !== 'publicFn');
        const parts: string[] = [];
        if (list.includes('publicFn')) parts.push("import { createServerFn as publicFn } from '@tanstack/react-start';");
        if (rest.length) parts.push(`import { ${rest.join(', ')} } from 'zitejs/start';`);
        return parts.join('\n');
      });
      return out === code ? null : { code: out, map: null };
    },
  };
}

export default defineConfig({
  resolve: {
    alias: [
      { find: /^zitejs\/start$/, replacement: src('standalone/platform/start.ts') },
      { find: /^zitejs\/db$/, replacement: src('standalone/platform/db/index.ts') },
      { find: /^@project\/components\/(.*)$/, replacement: src('vendor/components/$1') },
      { find: /^@\/(.*)$/, replacement: src('src/$1') },
    ],
  },
  define: {
    'import.meta.env.VITE_STANDALONE': JSON.stringify('1'),
    __BUILD_COMMIT__: JSON.stringify(buildCommit),
    __BUILD_TIME__: JSON.stringify(buildTime),
  },
  server: { port: Number(process.env.PORT || 3000) },
  plugins: [noExternalCdn(), publicFnToCreateServerFn(), tanstackStart(), viteReact()],
});

/** zxing-wasm ships a jsDelivr fallback URL. The app always passes its own wasm (locateFile), so the CDN is never
 *  needed; strip it so the bundle contains no fetchable outside address and CSP connect-src stays 'self'. */
function noExternalCdn() {
  return {
    name: 'vet:no-external-cdn',
    renderChunk(code: string) {
      return code.includes('fastly.jsdelivr.net') ? { code: code.replaceAll('https://fastly.jsdelivr.net/npm/', '/__no-cdn__/'), map: null } : null;
    },
  };
}

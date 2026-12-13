// Build the app for a plain Node server (no Zite platform).
// Run from apps/app:  npx vite build --config ../../selfhost/vite.config.ts
import { defineConfig, type Plugin } from 'vite';
import { tanstackStart } from '@tanstack/react-start/plugin/vite';
import viteReact from '@vitejs/plugin-react';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const app = path.resolve(here, '../apps/app');

/** Turns `publicFn({ method, description })` into TanStack's `createServerFn({ method })`. */
function publicFnToServerFn(): Plugin {
  return {
    name: 'selfhost-publicfn',
    enforce: 'pre',
    transform(code, id) {
      if (!/\.functions\.ts($|\?)/.test(id) || !code.includes('publicFn(')) return;
      const out = code
        .replace(/import\s*\{([^}]*)\}\s*from\s*'zitejs\/start';/, (_m, names: string) => {
          const rest = names.split(',').map(s => s.trim()).filter(n => n && n !== 'publicFn');
          return `import { createServerFn } from '@tanstack/react-start';${rest.length ? `\nimport { ${rest.join(', ')} } from 'zitejs/start';` : ''}`;
        })
        .replace(/publicFn\(\{\s*method:\s*('GET'|'POST')[^}]*\}\)/g, 'createServerFn({ method: $1 })');
      return { code: out, map: null };
    },
  };
}

export default defineConfig({
  root: app,
  envDir: here,
  resolve: {
    alias: [
      { find: /^pg$/, replacement: path.resolve(here, 'node_modules/pg/lib/index.js') },
      { find: 'zitejs/db', replacement: path.resolve(here, 'shims/db.ts') },
      { find: 'zitejs/start', replacement: path.resolve(here, 'shims/start.ts') },
      { find: /^@project\/components\/(.*)$/, replacement: path.resolve(here, '../packages/components/$1') },
      { find: /^@\/(.*)$/, replacement: `${app}/src/$1` },
    ],
  },
  ssr: { noExternal: ['pg', 'pg-pool', 'pg-protocol', 'pg-types', 'pgpass', 'pg-connection-string'] },
  plugins: [publicFnToServerFn(), tanstackStart({ srcDirectory: 'src' }), viteReact()],
});

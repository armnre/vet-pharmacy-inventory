import { execSync } from 'node:child_process';
import { defineConfig } from 'vite';
import { zite } from 'zitejs/start/plugin/vite';

// A7: build identity baked into the bundle (same names as the standalone build).
const buildCommit = (() => {
  try {
    return execSync('git rev-parse --short=12 HEAD', { cwd: __dirname, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim() || 'unknown';
  } catch {
    return 'unknown';
  }
})();

export default defineConfig({
  define: { __BUILD_COMMIT__: JSON.stringify(buildCommit), __BUILD_TIME__: JSON.stringify(new Date().toISOString()) },
  plugins: [zite()],
});

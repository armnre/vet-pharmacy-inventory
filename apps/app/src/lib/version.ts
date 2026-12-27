/** A7 — build identity shown in settings/diagnostics and reported by /api/health. */
declare const __BUILD_COMMIT__: string | undefined;
declare const __BUILD_TIME__: string | undefined;

export const APP_VERSION = '1.0.0';
export const BUILD_COMMIT = typeof __BUILD_COMMIT__ === 'string' && __BUILD_COMMIT__ ? __BUILD_COMMIT__ : 'dev';
export const BUILD_TIME = typeof __BUILD_TIME__ === 'string' ? __BUILD_TIME__ : '';

export function versionLine() {
  return `نسخهٔ ${APP_VERSION} · ${BUILD_COMMIT}${BUILD_TIME ? ` · ${BUILD_TIME}` : ''}`;
}

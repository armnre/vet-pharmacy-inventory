// Zite's regenerated src/routeTree.gen.ts imports the type of `.zite/start.ts`, which imports
// 'zitejs/start/instance' — a module that only exists on the Zite platform. The standalone
// (PostgreSQL) build never runs that file; this declaration only lets `tsc` type it.
declare module 'zitejs/start/instance' {
  export function createZiteStart(): unknown;
}

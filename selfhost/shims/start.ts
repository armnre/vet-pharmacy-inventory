// Self-hosted replacement for the parts of `zitejs/start` this app uses.
import { QueryClient } from '@tanstack/react-query';
import { createRouter, type AnyRoute } from '@tanstack/react-router';
import { setupRouterSsrQueryIntegration } from '@tanstack/react-router-ssr-query';

const STATUS = { BAD_REQUEST: 400, UNAUTHORIZED: 401, FORBIDDEN: 403, NOT_FOUND: 404, CONFLICT: 409, RATE_LIMITED: 429 } as const;
type Code = keyof typeof STATUS;

export class ZiteError extends Error {
  code: Code;
  status: number;
  constructor(code: Code | { code: Code; message: string; userFacingMessage?: string }, message?: string) {
    const o = typeof code === 'string' ? { code, message: message ?? code } : code;
    super(o.userFacingMessage ?? o.message);
    this.name = 'ZiteError';
    this.code = o.code;
    this.status = STATUS[o.code];
  }
}

export type ZiteRouterContext = { queryClient: QueryClient; user: null };

export function createZiteRouter<T extends AnyRoute>({ routeTree, ...rest }: { routeTree: T; defaultPreload?: 'intent' | false }) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { staleTime: 30_000 } } });
  const router = createRouter({ routeTree, context: { queryClient, user: null }, scrollRestoration: true, ...rest } as never);
  setupRouterSsrQueryIntegration({ router: router as never, queryClient });
  return router;
}

// `publicFn(...)` is rewritten to TanStack's `createServerFn(...)` at build time (see vite.config.ts),
// so this export only exists for imports to resolve.
export const publicFn = (() => {
  throw new Error('publicFn must be compiled by the self-host build');
}) as unknown as typeof import('@tanstack/react-start').createServerFn;

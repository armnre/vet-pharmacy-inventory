/**
 * `zitejs/start` for the standalone (Node/Ubuntu) build — only what this app uses.
 * `publicFn(...)` calls are rewritten at build time to TanStack's own `createServerFn`
 * (see vite.config.node.ts), because TanStack's compiler only compiles a server function
 * written as a createServerFn chain. This module supplies the types and the rest.
 */
import { createMiddleware, createServerFn } from '@tanstack/react-start';
import { QueryClient } from '@tanstack/react-query';
import { createRouter, type AnyRoute } from '@tanstack/react-router';
import { setupRouterSsrQueryIntegration } from '@tanstack/react-router-ssr-query';

type FnOptions = { method: 'GET' | 'POST'; description: string };
export const publicFn = ((opts: FnOptions) => createServerFn({ method: opts.method })) as unknown as (
  opts: FnOptions,
) => ReturnType<typeof createServerFn<'POST'>>;

const STATUS = { BAD_REQUEST: 400, UNAUTHORIZED: 401, FORBIDDEN: 403, NOT_FOUND: 404, CONFLICT: 409, RATE_LIMITED: 429 } as const;
export type ZiteErrorCode = keyof typeof STATUS;

/** Expected failure whose message is shown to the user. */
export class ZiteError extends Error {
  code: ZiteErrorCode;
  status: number;
  userFacingMessage: string;
  constructor(codeOrOpts: ZiteErrorCode | { code: ZiteErrorCode; message: string; userFacingMessage?: string }, message?: string) {
    const o = typeof codeOrOpts === 'string' ? { code: codeOrOpts, message: message ?? codeOrOpts } : codeOrOpts;
    super(o.userFacingMessage ?? o.message);
    this.name = 'ZiteError';
    this.code = o.code;
    this.status = STATUS[o.code];
    this.userFacingMessage = o.userFacingMessage ?? o.message;
  }
}

/** API routes: this app authenticates with its own staff tokens, so route access is open and each handler checks. */
export const anyone = createMiddleware().server(({ next }) => next());

export type ZiteRouterContext = { queryClient: QueryClient; user: null };

export function createZiteRouter<T extends AnyRoute>(opts: { routeTree: T; defaultPreload?: 'intent' | 'viewport' | 'render' | false }) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { staleTime: 30_000 } } });
  const router = createRouter({
    routeTree: opts.routeTree,
    defaultPreload: opts.defaultPreload,
    context: { queryClient, user: null } satisfies ZiteRouterContext,
    scrollRestoration: true,
  });
  setupRouterSsrQueryIntegration({ router, queryClient });
  return router;
}

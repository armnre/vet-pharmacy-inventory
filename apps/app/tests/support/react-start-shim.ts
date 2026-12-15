/**
 * Test-only stand-in for `@tanstack/react-start`: runs a server function's own validator and
 * handler in-process (no HTTP), so tests exercise the real handler code against real PostgreSQL.
 */
type Schema = { parse: (v: unknown) => unknown };
type Handler = (o: { data: unknown }) => unknown;

export function createServerFn(_opts?: { method?: string }) {
  let schema: Schema | undefined;
  const builder = {
    validator(s: Schema) {
      schema = s;
      return builder;
    },
    inputValidator(s: Schema) {
      return builder.validator(s);
    },
    handler(fn: Handler) {
      return async (o: { data?: unknown } = {}) => fn({ data: schema ? schema.parse(o.data) : o.data });
    },
  };
  return builder;
}

export function createMiddleware() {
  const m = { server: () => m };
  return m;
}

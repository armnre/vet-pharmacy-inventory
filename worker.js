
const __hardStopSetTimeout = globalThis.setTimeout.bind(globalThis);
const __hardStopNow = Date.now.bind(Date);
export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (url.pathname !== '/execute') {
      return new Response('Not Found', { status: 404 });
    }

    // Runtime FIRST: importing it installs the request-scoped accessors that
    // back __ZITE_EXECUTION_CONFIG__ & co., so nothing may touch those globals
    // before this line. On a warm isolate the module is ESM-cached and this is
    // effectively free.
    const __rt = await import('./__zite-runtime__.js');

    // Everything per-request now arrives in the body. The isolate's env is
    // frozen at creation, so anything read from it on a warm isolate would be
    // the FIRST request's values.
    const __body = await request.json().catch(() => ({}));
    // Fresh object every request: several caches key off config identity.
    const __ziteConfig = { ...(__body.executionConfig || {}) };
    const __input = __body.input !== undefined ? __body.input : {};
    // The sender guarantees a shaped context, but it deploys separately from
    // this worker — default here so the guarantee endpoint code relies on holds
    // regardless of which workflow-runner version sent the request (ZIT-5082).
    const __context = __body.context ?? { user: null };
    // Saved results of a prior attempt's completed steps; step.run replays
    // these instead of re-running their side effects.
    // No prototype: assigning a step named `__proto__` would otherwise set it.
    const __stepMemos = Object.assign(Object.create(null),
      __body.stepMemos && typeof __body.stepMemos === 'object' && !Array.isArray(__body.stepMemos)
        ? __body.stepMemos : {});
    const __sleepMode = __body.sleepMode === 'skip' ? 'skip' : 'refuse';

    return __rt.runWithRequestContext({
      config: __ziteConfig,
      waitUntil: ctx?.waitUntil?.bind(ctx),
    }, async () => {

    const __execStartTime = __hardStopNow();
    const __scriptTimeoutBody = () => ({
      message: 'Script execution timed out',
      error: 'Script execution timed out',
      code: 'SCRIPT_TIMEOUT',
      errorOrigin: 'app',
    });
    let __hardStopResolve = undefined;
    const __hardStop = new Promise((resolve) => { __hardStopResolve = resolve; });
    const __hardStopResponse = () => {
      const __timeoutBody = __scriptTimeoutBody();
      const __collected = globalThis.__ZITE_LOG_COLLECTOR__;
      return Response.json({
        ...__timeoutBody,
        ...(__collected ? {
          __logs: __collected,
          __logMeta: {
            success: false,
            output: undefined,
            error: { message: __timeoutBody.message, code: __timeoutBody.code },
            durationMs: __hardStopNow() - __execStartTime,
          },
        } : {}),
      }, { status: 504 });
    };
    const __fireHardStop = async () => {
      __rt.closeOutbound();
      try {
        await Promise.race([
          globalThis.__ZITE_FLUSH_AI_USAGE__?.(),
          new Promise((resolve) => { __hardStopSetTimeout(resolve, 2000); }),
        ]);
      } catch {}
      const __timedOut = __hardStopResponse();
      __hardStopResolve(__timedOut);
      return __timedOut;
    };
    const __main = async () => {
    let __execSuccess = false;
    let __execResult = undefined;
    let __execError = undefined;
    let __response = undefined;
    // Platform until the customer's endpoint is actually reached: runtime setup
    // and a bundle that fails to import are ours, and mislabelling those as the
    // app's would hide them.
    let __errorOrigin = "platform";
    // Whether the endpoint's own code began.
    let __executeCalled = false;
    // Which step.run step the run failed in; a resume picks up there.
    let __failedStep = undefined;

    let __steps = undefined;

    try {

      // =======================================================================
      // Set up cache service RPC stub (for integration read caching via KV)
      // Used by Airtable and other integrations to cache read operations.
      // Isolate-scoped: the stub is baked into env at creation and holds no
      // per-request state of ours.
      // =======================================================================
      if (env.CACHE_SERVICE) {
        globalThis.__ZITE_CACHE_SERVICE__ = env.CACHE_SERVICE;
      }

      // =======================================================================
      // Set up env vars for real SDK integrations
      // These allow LLM code to access tokens via process.env
      // E.g., process.env.ZITE_GOOGLECALENDAR_ACCESS_TOKEN
      //
      // Written ONCE per isolate, deliberately NOT rewritten per request.
      //
      // executionConfig.env is hashed into the worker ID, so every request that
      // lands on a given isolate has byte-identical env by construction — there
      // is nothing for a per-request rewrite to change. What it WOULD change is
      // the one thing it must not touch: on a 401 the fetch interceptor writes
      // the refreshed access token straight into process.env. A concurrent
      // request rewriting process.env from its own (older) config would stomp
      // that token back, and the first request's "already refreshed" fast path
      // would then see the old value and refresh a second time — which, with
      // providers that rotate refresh tokens, can invalidate the first refresh
      // and surface a real 401 to the user.
      // =======================================================================
      if (typeof process === 'undefined') {
        globalThis.process = { env: {} };
      }
      if (!globalThis.__ZITE_ENV_READY__ && __ziteConfig?.env) {
        for (const [key, value] of Object.entries(__ziteConfig.env)) {
          process.env[key] = value;
        }
        globalThis.__ZITE_ENV_READY__ = true;
      }

      // =======================================================================
      // REQUIRE() SHIM - Enable CommonJS SDKs to work in CF Workers
      //
      // Isolate-scoped and hoisted: this dynamic-imports ~24 node builtins, and
      // on a warm isolate none of it needs to run again.
      // =======================================================================
      // Memoized as a PROMISE, not a boolean. With a boolean, two concurrent
      // requests on a cold isolate both see the flag unset and both run the ~24
      // dynamic imports below. A promise means the second one awaits the first.
      globalThis.__ZITE_NODE_SHIM__ = globalThis.__ZITE_NODE_SHIM__ ?? (async () => {
      const safeImport = async (name) => {
        try { return await import(name); } catch { return null; }
      };

      const __nodeModules = {};
      const moduleNames = [
        'util', 'stream', 'buffer', 'events', 'querystring', 'path',
        'url', 'punycode', 'string_decoder', 'assert', 'crypto',
        'http', 'https', 'http2', 'net', 'tls', 'fs', 'os', 'zlib', 'timers',
        'dns', 'async_hooks', 'cluster', 'process', 'tty'
      ];
      for (const name of moduleNames) {
        const mod = await safeImport(name);
        if (mod) __nodeModules[name] = mod;
      }

      // Stubs for modules that SDKs import but don't use
      __nodeModules['child_process'] = {
        exec: () => { throw new Error('child_process not available in Workers'); },
        execSync: () => { throw new Error('child_process not available in Workers'); },
        spawn: () => { throw new Error('child_process not available in Workers'); },
        spawnSync: () => { throw new Error('child_process not available in Workers'); },
        fork: () => { throw new Error('child_process not available in Workers'); },
        execFile: () => { throw new Error('child_process not available in Workers'); },
        execFileSync: () => { throw new Error('child_process not available in Workers'); },
      };
      __nodeModules['tty'] = {
        isatty: () => false,
        ReadStream: class {},
        WriteStream: class {},
      };
      // Stub http2 to force googleapis/gaxios to use HTTP/1.1
      // CF Workers http2 is "partially supported (non-functional)" - imports work but connections fail
      // By stubbing connect() to throw, gaxios falls back to http/https modules which work fine
      __nodeModules['http2'] = {
        connect: () => { throw new Error('http2 not available in Workers'); },
        constants: {},
        getDefaultSettings: () => ({}),
        getPackedSettings: () => Buffer.alloc(0),
        getUnpackedSettings: () => ({}),
        sensitiveHeaders: Symbol('http2.sensitiveHeaders'),
        createServer: () => { throw new Error('http2 not available in Workers'); },
        createSecureServer: () => { throw new Error('http2 not available in Workers'); },
      };

      globalThis.require = function(moduleName) {
        const name = moduleName.replace(/^node:/, '');
        if (__nodeModules[name]) {
          const mod = __nodeModules[name];
          return mod.default !== undefined ? mod.default : mod;
        }
        throw new Error('Cannot find module \'' + moduleName + '\'');
      };
      globalThis.require.resolve = (m) => m;
      globalThis.module = { exports: {} };
      globalThis.exports = globalThis.module.exports;
      })();
      await globalThis.__ZITE_NODE_SHIM__;

      // Dynamic import endpoint module - sets globalThis.__endpoint
      await import('./endpoint.js');

      const endpoint = globalThis.__endpoint;

      const __platformFired = !!__input && typeof __input === 'object' && (
        Object.prototype.hasOwnProperty.call(__input, '__cron') ||
        Object.prototype.hasOwnProperty.call(__input, '__webhook')
      );
      let __validatedInput = __input;
      if (endpoint && endpoint.validatesInput !== true && !__platformFired) {
        let __parsed;
        let __parsedOk = false;
        try {
          __parsed = __rt.__validateEndpointInput(endpoint.inputSchema, __input);
          __parsedOk = true;
        } catch (__schemaErr) {
          if (false) throw __schemaErr;
          // Structured so the count can be grouped without parsing prose.
          // `app` and `endpoint` are also columns on the run log, but the
          // line has to stand on its own when it is read anywhere else.
          //
          // Both come off the execution config: `workflowId` IS the endpoint
          // name (publicController sets it that way), and EndpointConfig itself
          // carries no id. `appPublicId` is absent on older runner payloads.
          const __cfg = globalThis.__ZITE_EXECUTION_CONFIG__;
          console.warn(
            '[endpoint-input-schema] ' +
              JSON.stringify({
                app: (__cfg && __cfg.appPublicId) || null,
                endpoint: (__cfg && __cfg.workflowId) || null,
                fields: (__schemaErr && __schemaErr.inputIssuePaths) || [],
                reason:
                  (__schemaErr && __schemaErr.message) || String(__schemaErr),
              }),
          );
        }
        // Outside the catch: a missing helper means a stale prebundled runtime,
        // not a schema violation, and should not be logged as one every request.
        if (__parsedOk) __validatedInput = __rt.__applyEndpointInputDefaults(endpoint.inputSchema, __input, __parsed);
      }


      const __executeParams = (extra) => ({
        input: __validatedInput,
        context: __context,
        step: __step,
        ...extra,
      });


      __steps = __rt.__createStepRuntime({
        memos: __stepMemos,
        sleeps: __sleepMode,
      });
      const __step = __steps.step;

      __errorOrigin = "app";

      if (!endpoint || typeof endpoint.execute !== 'function') {
        __response = Response.json({
          message: "Error executing endpoint",
          error: "Endpoint not found or missing execute function"
        }, { status: 500 });
      } else {
        const __scriptTimeoutMs = typeof __body.scriptTimeoutMs === 'number' && __body.scriptTimeoutMs > 0
          ? __body.scriptTimeoutMs : undefined;
        const __remainingBudgetMs = __scriptTimeoutMs === undefined
          ? undefined : __scriptTimeoutMs - (__hardStopNow() - __execStartTime);
        if (__remainingBudgetMs !== undefined && __remainingBudgetMs <= 0) {
          return await __fireHardStop();
        }
        if (__remainingBudgetMs !== undefined) {
          __hardStopSetTimeout(() => { void __fireHardStop(); }, __remainingBudgetMs);
        }
        const __writtenChunks = [];
        __executeCalled = true;
        const __execution = Promise.resolve(endpoint.execute(__executeParams({
          stream: endpoint.stream ? {
            write: async (data) => { __writtenChunks.push(data); },
            forward: async (asyncIterable) => {
              let collected = '';
              for await (const chunk of asyncIterable) collected += chunk;
              __writtenChunks.push(collected);
              return collected;
            }
          } : undefined,
        }))).then((value) => ({ value }), (error) => ({ error }));
        const __finished = await __execution;
        if ('error' in __finished) throw __finished.error;
        __execResult = __finished.value;
        if (__execResult && typeof __execResult[Symbol.asyncIterator] === 'function') {
          let collected = '';
          for await (const chunk of __execResult) collected += chunk;
          __execResult = collected;
        }
        if (__execResult === undefined && __writtenChunks.length > 0) {
          __execResult = __writtenChunks;
        }
        __execSuccess = true;
        __response = Response.json({
          message: "Endpoint executed successfully",
          result: __execResult
        });
      }
    } catch (error) {
      const __isError = error instanceof Error;
      let __errorMessage;
      if (__isError) {
        __errorMessage = error.message;
      } else {
        try { __errorMessage = error && typeof error === 'object' ? JSON.stringify(error) : String(error); }
        catch { __errorMessage = String(error); }
      }
      __errorMessage = __errorMessage || "Endpoint execution failed";
      const __errorStack = __isError ? error.stack : undefined;
      // The run log takes a string code; an HTTP client's numeric 403 would
      // otherwise lose the call's log.
      const __errorCode = __isError && error.code != null ? String(error.code) : undefined;
      const __errorName = __isError ? error.name : undefined;
      // Our own service failing, surfaced through the app's stack.
      if (__errorOrigin === "app" && error && typeof error === "object"
          && error["zitePlatformFault"] === true) {
        __errorOrigin = "platform";
      }
      // ZiteError carries an optional author-written message for end users,
      // kept separate from the technical one so logs and users can differ.
      // Undefined on a plain Error, and dropped by JSON.stringify then.
      const __errorUserFacing = __isError ? error.userFacingMessage : undefined;

      __execError = {
        message: __errorMessage,
        code: __errorCode,
        stack: __errorStack,
        userFacingMessage: __errorUserFacing,
      };
      if (error && typeof error === 'object' && typeof error.__ziteFailedStep === 'string') {
        __failedStep = error.__ziteFailedStep;
      }

      if (__errorName === 'ZiteError' && __errorCode) {
        const statusMap = {
          'BAD_REQUEST': 400, 'UNAUTHORIZED': 401, 'FORBIDDEN': 403,
          'NOT_FOUND': 404, 'CONFLICT': 409, 'RATE_LIMITED': 429, 'INTERNAL_ERROR': 500,
        };
        __response = Response.json({
          message: __errorMessage, error: __errorMessage, code: __errorCode,
          stack: __errorStack, userFacingMessage: __errorUserFacing,
          errorOrigin: __errorOrigin,
          ...(__failedStep !== undefined ? { failedStep: __failedStep } : {})
        }, { status: statusMap[__errorCode] || 500 });
      } else {
        __response = Response.json({
          message: "Error executing endpoint",
          error: __errorMessage,
          stack: __errorStack,
          userFacingMessage: __errorUserFacing,
          errorOrigin: __errorOrigin,
          ...(__failedStep !== undefined ? { failedStep: __failedStep } : {})
        }, { status: 500 });
      }
    }

    // Flush in-flight AI-usage drains so their usage events are in the collector
    // before we harvest it — otherwise streaming AI usage (esp. endpoints that
    // return JSON) is pushed after this point and lost / unbilled.

    if (__steps) await __steps.settle();

    await globalThis.__ZITE_FLUSH_AI_USAGE__?.();

    // Collect logs to return with response (parent will submit async via waitUntil)
    const logs = globalThis.__ZITE_LOG_COLLECTOR__;
    const logData = logs ? {
      __logs: logs,
      __logMeta: {
        success: __execSuccess,
        output: __execResult,
        error: __execError,
        durationMs: __hardStopNow() - __execStartTime,
        ...(__failedStep !== undefined ? { failedStep: __failedStep } : {}),
      },
    } : {};

    // No cleanup of __ZITE_* globals: they are request-scoped via
    // AsyncLocalStorage and die with the store. __endpoint and the runtime init
    // flag are isolate-lifetime — nulling them is exactly what used to break the
    // second request on a reused isolate (the ESM module cache means neither
    // endpoint.js nor the runtime module re-runs its top level).

    const responseBody = await __response.json();
    const demoData = globalThis.__ZITE_DEMO_WRITE_REFUSED__
      ? { __demoWriteRefused: true }
      : {};
    const reachData = __executeCalled ? {} : { __endpointNotReached: true };
    return Response.json({ ...responseBody, ...logData, ...demoData, ...reachData }, { status: __response.status });
    };
    return Promise.race([__main(), __hardStop]);

    });
  }
};

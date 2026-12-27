import { z } from 'zod';

// The production CSP has no 'unsafe-eval'. On first parse zod probes `Function('')` to decide whether it may
// JIT-compile schemas; the blocked call fires a securitypolicyviolation (blockedURI "eval") even though zod
// catches it. Forcing jitless mode up front keeps the console and the scan diagnostics report clean.
z.config({ jitless: true });

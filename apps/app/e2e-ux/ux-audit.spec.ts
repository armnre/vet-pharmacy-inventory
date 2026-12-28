import { test, type BrowserContext, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import fs from 'node:fs';
import path from 'node:path';
import { createHash, randomBytes } from 'node:crypto';
import pg from 'pg';

/**
 * U0 — UX baseline audit (docs/ux/AUDIT-UX.md).
 *
 * For every role (three built-in roles, two dynamic roles and the viewer) and every route it captures a
 * full-page screenshot at 390×844 (mobile) and 1440×900 (desktop) into docs/ux/audit/, plus objective
 * numbers per page: interactive elements, tap targets below 44px/52px, nested tablists, horizontal overflow,
 * page height, access-denied / redirect / page errors and serious+critical axe violations.
 *
 * A second test measures real taps: starting from «خانه» it expands only navigation links and segmented tabs
 * whose name fits the core tasks (ثبت مصرف، ارسال، دریافت جعبه، درخواست، ورود کالا، موجودی، بیشتر), one fresh
 * page load per click, and reports the shortest click path to each task's target screen per role.
 *
 * Env: BASE_URL, DATABASE_URL (seeds one session per role), CHROMIUM_PATH (from the Playwright config),
 *      UX_AUDIT_DIR (default docs/ux/audit), UX_ROLES (comma-separated keys, smoke runs), UX_SKIP_TAPS=1.
 */

type RoleKey = 'admin' | 'keeper' | 'branch' | 'farm-manager' | 'vet-worker' | 'viewer';
type BaseRole = 'admin' | 'keeper' | 'branch' | 'viewer';
type RoleDef = {
  key: RoleKey;
  label: string;
  role: BaseRole;
  locKind: 'central' | 'branch' | 'farm';
  dynamic?: { name: string; perms: string[]; canConsume: boolean; canRequest: boolean };
};

const BRANCH_ALL = ['consume', 'box-receive', 'scan', 'stock-view', 'cold-chain', 'request', 'notifications', 'guide'];

const ROLES: RoleDef[] = [
  { key: 'admin', label: 'مدیر سیستم', role: 'admin', locKind: 'central' },
  { key: 'keeper', label: 'انباردار مرکزی', role: 'keeper', locKind: 'central' },
  { key: 'branch', label: 'کاربر شعبه/مزرعه', role: 'branch', locKind: 'branch' },
  { key: 'farm-manager', label: 'مدیر مزرعه (نقش پویا)', role: 'branch', locKind: 'farm', dynamic: { name: 'مدیر مزرعه', perms: BRANCH_ALL, canConsume: true, canRequest: true } },
  {
    key: 'vet-worker',
    label: 'دامپزشک/کارگر (نقش پویا)',
    role: 'branch',
    locKind: 'farm',
    dynamic: { name: 'دامپزشک / کارگر', perms: ['consume', 'scan', 'stock-view', 'notifications', 'guide'], canConsume: true, canRequest: false },
  },
  { key: 'viewer', label: 'ناظر', role: 'viewer', locKind: 'central' },
];

const ROUTES = [
  '/',
  '/stock',
  '/scan',
  '/out',
  '/receive',
  '/map',
  '/more',
  '/more/users',
  '/more/roles',
  '/more/locations',
  '/more/settings',
  '/more/geofences',
  '/more/api-keys',
  '/more/items',
  '/more/import',
  '/more/labels',
  '/more/manufacturers',
  '/more/suppliers',
  '/more/notifications',
  '/more/reports',
  '/more/purchasing',
  '/more/invoices',
  '/more/cold-chain',
  '/more/controlled',
  '/more/guide',
  '/more/scan-diagnostics',
  '/admin',
];

const VIEWPORTS = [
  { name: 'mobile', width: 390, height: 844 },
  { name: 'desktop', width: 1440, height: 900 },
] as const;

const OUT = path.resolve(process.env.UX_AUDIT_DIR || path.join(process.cwd(), 'docs', 'ux', 'audit'));
const roleFilter = process.env.UX_ROLES ? new Set(process.env.UX_ROLES.split(',').map(s => s.trim())) : null;
const activeRoles = ROLES.filter(r => !roleFilter || roleFilter.has(r.key));

function slugOf(route: string): string {
  if (route === '/') return 'home';
  return route.replace(/^\/+/, '').replace(/\//g, '-');
}

async function seedSessions(): Promise<Record<RoleKey, string>> {
  const c = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await c.connect();
  try {
    const locOf = async (kind: RoleDef['locKind']): Promise<string> => {
      const where = kind === 'central' ? '"isCentral" = true' : `kind = '${kind}'`;
      const r = await c.query(`SELECT id FROM "Locations" WHERE active IS NOT FALSE AND ${where} ORDER BY name LIMIT 1`);
      if (r.rows[0]) return r.rows[0].id as string;
      const any = await c.query('SELECT id FROM "Locations" ORDER BY name LIMIT 1');
      if (!any.rows[0]) throw new Error('No locations: run `npm run db:seed` first.');
      return any.rows[0].id as string;
    };
    const hasPerms = (await c.query(`SELECT 1 FROM information_schema.columns WHERE table_name = 'Roles' AND column_name = 'permissions'`)).rows.length > 0;
    const out = {} as Record<RoleKey, string>;
    for (const [i, r] of ROLES.entries()) {
      const loc = await locOf(r.locKind);
      let customRoleId: string | null = null;
      if (r.dynamic) {
        const found = await c.query('SELECT id FROM "Roles" WHERE name = $1', [r.dynamic.name]);
        if (found.rows[0]) customRoleId = found.rows[0].id as string;
        else if (hasPerms) {
          customRoleId = (
            await c.query(
              'INSERT INTO "Roles" (name, "baseRole", "canConsume", "canRequest", "geoRequired", active, permissions) VALUES ($1,$2,$3,$4,false,true,$5) RETURNING id',
              [r.dynamic.name, r.role, r.dynamic.canConsume, r.dynamic.canRequest, JSON.stringify(r.dynamic.perms)],
            )
          ).rows[0].id as string;
        } else {
          customRoleId = (
            await c.query('INSERT INTO "Roles" (name, "baseRole", "canConsume", "canRequest", "geoRequired", active) VALUES ($1,$2,$3,$4,false,true) RETURNING id', [
              r.dynamic.name,
              r.role,
              r.dynamic.canConsume,
              r.dynamic.canRequest,
            ])
          ).rows[0].id as string;
        }
      }
      const phone = `0900001${String(1000 + i).slice(-4)}`;
      const existing = await c.query('SELECT id FROM "Staff" WHERE phone = $1', [phone]);
      let staffId: string;
      if (existing.rows[0]) {
        staffId = existing.rows[0].id as string;
        await c.query('UPDATE "Staff" SET "locationIds" = $2, "customRoleId" = $3, active = true WHERE id = $1', [staffId, JSON.stringify([loc]), customRoleId]);
      } else {
        staffId = (
          await c.query('INSERT INTO "Staff" (name, phone, role, "locationIds", active, "customRoleId") VALUES ($1,$2,$3,$4,true,$5) RETURNING id', [
            r.label,
            phone,
            r.role,
            JSON.stringify([loc]),
            customRoleId,
          ])
        ).rows[0].id as string;
      }
      const token = randomBytes(24).toString('hex');
      await c.query('INSERT INTO "Sessions" (token, "staffId", "expiresAt") VALUES ($1,$2,$3)', [createHash('sha256').update(token).digest('hex'), staffId, new Date(Date.now() + 6 * 3600_000).toISOString()]);
      out[r.key] = token;
    }
    return out;
  } finally {
    await c.end();
  }
}

async function settle(page: Page) {
  await page.waitForLoadState('domcontentloaded');
  await page
    .waitForFunction(
      () => {
        const main = document.querySelector('main, #main');
        const login = document.querySelector('form');
        return Boolean(main || login);
      },
      null,
      { timeout: 20_000 },
    )
    .catch(() => {});
  await page.waitForTimeout(450);
}

type PageMetrics = {
  url: string;
  heading: string;
  denied: boolean;
  noLocation: boolean;
  interactive: number;
  interactiveMain: number;
  small44: number;
  small52: number;
  tablists: number;
  nestedTablists: number;
  overflow: number;
  height: number;
  axeSerious: string[];
  axeCritical: string[];
  pageErrors: string[];
};

const MEASURE = () => {
  const visible = (el: Element) => {
    const r = el.getBoundingClientRect();
    const cs = getComputedStyle(el);
    return r.width > 1 && r.height > 1 && cs.visibility !== 'hidden' && cs.display !== 'none';
  };
  const sel = 'a[href], button, input:not([type=hidden]), select, textarea, [role="button"], [role="tab"], [role="switch"], [role="checkbox"], summary';
  const all = [...document.querySelectorAll(sel)].filter(visible);
  const inMain = all.filter(el => el.closest('main, #main'));
  const rect = (el: Element) => el.getBoundingClientRect();
  const small44 = all.filter(el => rect(el).width < 44 || rect(el).height < 44).length;
  const small52 = all.filter(el => rect(el).width < 52 || rect(el).height < 52).length;
  const tablists = [...document.querySelectorAll('[role="tablist"]')];
  const nestedTablists = tablists.filter(t => t.parentElement?.closest('[role="tablist"]')).length;
  const text = document.body?.innerText ?? '';
  const root = document.documentElement;
  return {
    heading: (document.querySelector('h1') as HTMLElement | null)?.innerText?.trim() ?? '',
    denied: text.includes('به این بخش دسترسی ندارید'),
    noLocation: text.includes('هیچ محلی به حساب شما تخصیص داده نشده'),
    interactive: all.length,
    interactiveMain: inMain.length,
    small44,
    small52,
    tablists: tablists.length,
    nestedTablists,
    overflow: root.scrollWidth - root.clientWidth,
    height: root.scrollHeight,
  };
};

async function axeOf(page: Page): Promise<{ serious: string[]; critical: string[] }> {
  try {
    const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
    const pick = (impact: string) => r.violations.filter(v => v.impact === impact).map(v => `${v.id}(x${v.nodes.length})`);
    return { serious: pick('serious'), critical: pick('critical') };
  } catch (e) {
    return { serious: [`axe-failed:${e instanceof Error ? e.message.split('\n')[0] : 'error'}`], critical: [] };
  }
}

type AuditPage = { role: string; roleLabel: string; route: string; viewport: string; status: 'ok' | 'denied' | 'redirected'; shot: string } & Omit<PageMetrics, 'url'> & { url: string };

test.describe.configure({ mode: 'serial' });

test('U0 audit: every role × route × viewport (screenshots, heuristic metrics, axe)', async ({ browser }) => {
  test.skip(!process.env.DATABASE_URL, 'DATABASE_URL not set');
  fs.mkdirSync(OUT, { recursive: true });
  const tokens = await seedSessions();
  const pages: AuditPage[] = [];

  const runContext = async (ctx: BrowserContext, roleKey: string, roleLabel: string, viewport: string) => {
    const page = await ctx.newPage();
    let errors: string[] = [];
    page.on('pageerror', e => errors.push(String(e.message).split('\n')[0].slice(0, 160)));
    for (const route of ROUTES) {
      errors = [];
      let status: AuditPage['status'] = 'ok';
      try {
        await page.goto(route, { waitUntil: 'domcontentloaded' });
        await settle(page);
        const finalPath = new URL(page.url()).pathname;
        if (finalPath === '/login') status = 'redirected';
      } catch (e) {
        errors.push(`goto-failed:${e instanceof Error ? e.message.split('\n')[0] : 'error'}`);
        status = 'redirected';
      }
      const m = await page.evaluate(MEASURE).catch(() => null);
      const ax = await axeOf(page);
      const shot = `${roleKey}__${slugOf(route)}__${viewport}.jpg`;
      await page
        .screenshot({ path: path.join(OUT, shot), fullPage: true, type: 'jpeg', quality: 52, animations: 'disabled', caret: 'hide', scale: 'css' })
        .catch(() => {});
      if (m && m.denied) status = 'denied';
      pages.push({
        role: roleKey,
        roleLabel,
        route,
        viewport,
        status,
        url: page.url(),
        shot,
        heading: m?.heading ?? '',
        denied: m?.denied ?? false,
        noLocation: m?.noLocation ?? false,
        interactive: m?.interactive ?? 0,
        interactiveMain: m?.interactiveMain ?? 0,
        small44: m?.small44 ?? 0,
        small52: m?.small52 ?? 0,
        tablists: m?.tablists ?? 0,
        nestedTablists: m?.nestedTablists ?? 0,
        overflow: m?.overflow ?? 0,
        height: m?.height ?? 0,
        axeSerious: ax.serious,
        axeCritical: ax.critical,
        pageErrors: [...new Set(errors)],
      });
      console.log(`[audit] ${roleKey} ${route} ${viewport} → ${status} interactive=${m?.interactive ?? '?'} small52=${m?.small52 ?? '?'} axe=${ax.serious.length + ax.critical.length}`);
    }
    await page.close();
  };

  for (const vp of VIEWPORTS) {
    for (const role of activeRoles) {
      const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, locale: 'fa-IR', deviceScaleFactor: 1 });
      await ctx.addInitScript((t: string) => {
        try {
          localStorage.setItem('vet_token', t);
          localStorage.setItem('vet_theme', '');
        } catch {
          /* storage unavailable */
        }
      }, tokens[role.key]);
      await runContext(ctx, role.key, role.label, vp.name);
      await ctx.close();
    }
    // guest: the login screen without a session
    const guest = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, locale: 'fa-IR', deviceScaleFactor: 1 });
    const gp = await guest.newPage();
    await gp.goto('/login', { waitUntil: 'domcontentloaded' });
    await settle(gp);
    const gm = await gp.evaluate(MEASURE).catch(() => null);
    const gax = await axeOf(gp);
    const gshot = `guest__login__${vp.name}.jpg`;
    await gp.screenshot({ path: path.join(OUT, gshot), fullPage: true, type: 'jpeg', quality: 52, animations: 'disabled', caret: 'hide', scale: 'css' }).catch(() => {});
    pages.push({
      role: 'guest',
      roleLabel: 'مهمان (صفحهٔ ورود)',
      route: '/login',
      viewport: vp.name,
      status: 'ok',
      url: gp.url(),
      shot: gshot,
      heading: gm?.heading ?? '',
      denied: false,
      noLocation: false,
      interactive: gm?.interactive ?? 0,
      interactiveMain: gm?.interactiveMain ?? 0,
      small44: gm?.small44 ?? 0,
      small52: gm?.small52 ?? 0,
      tablists: gm?.tablists ?? 0,
      nestedTablists: gm?.nestedTablists ?? 0,
      overflow: gm?.overflow ?? 0,
      height: gm?.height ?? 0,
      axeSerious: gax.serious,
      axeCritical: gax.critical,
      pageErrors: [],
    });
    console.log(`[audit] guest /login ${vp.name} → ok`);
    await guest.close();
  }

  const meta = {
    generatedAt: new Date().toISOString(),
    baseUrl: process.env.BASE_URL || 'http://127.0.0.1:3000',
    viewports: VIEWPORTS,
    roles: ROLES.map(r => ({ key: r.key, label: r.label, role: r.role, dynamic: r.dynamic ? { name: r.dynamic.name, perms: r.dynamic.perms } : null })),
    routes: ROUTES,
  };
  fs.writeFileSync(path.join(OUT, 'metrics.json'), JSON.stringify({ meta, pages }, null, 1), 'utf8');
  console.log(`[audit] wrote ${pages.length} page records to ${path.join(OUT, 'metrics.json')}`);
});

/* ───────────────────────── tap-count crawl ───────────────────────── */

type Edge = { to: string; via: string };

function normUrl(raw: string, role: RoleKey): string {
  const u = new URL(raw);
  let p = u.pathname.replace(/\/+$/, '') || '/';
  const sp = new URLSearchParams(u.search);
  if (p === '/out' && sp.get('tab') === 'receive') {
    p = '/receive';
    sp.delete('tab');
    sp.set('mode', 'box');
  }
  if (p === '/out' && !sp.has('tab')) sp.set('tab', 'use');
  const zoneBox = role === 'branch' || role === 'farm-manager' || role === 'vet-worker';
  if (p === '/receive' && !sp.has('mode') && zoneBox) sp.set('mode', 'box');
  const out = new URLSearchParams([...sp.entries()].sort(([a], [b]) => a.localeCompare(b)));
  const q = out.toString();
  return p + (q ? `?${q}` : '');
}

type TapTask = { key: string; label: string; roles: RoleKey[]; target: (state: string) => boolean };

const TASKS: TapTask[] = [
  { key: 'use', label: 'ثبت مصرف', roles: ['admin', 'keeper', 'branch', 'farm-manager', 'vet-worker'], target: s => s === '/out?tab=use' },
  { key: 'attendance', label: 'ثبت حضور', roles: ['admin', 'keeper', 'branch', 'farm-manager', 'vet-worker', 'viewer'], target: () => false },
  { key: 'box-receive', label: 'دریافت جعبه', roles: ['keeper', 'branch', 'farm-manager', 'vet-worker'], target: s => s === '/receive?mode=box' },
  { key: 'send', label: 'ارسال جعبه', roles: ['admin', 'keeper'], target: s => s === '/out?tab=send' },
  { key: 'request', label: 'ثبت درخواست دارو', roles: ['branch', 'farm-manager'], target: s => s === '/out?tab=requests' },
  { key: 'review', label: 'بازبینی درخواست', roles: ['admin', 'keeper'], target: s => s === '/out?tab=requests' },
  { key: 'goods-in', label: 'ورود کالا', roles: ['admin', 'keeper'], target: s => s === '/receive' },
  { key: 'stock', label: 'دیدن موجودی', roles: ['admin', 'keeper', 'branch', 'farm-manager', 'vet-worker', 'viewer'], target: s => s === '/stock' },
];

// Control names the crawl is allowed to follow: the task words themselves plus the «بیشتر» hub.
const CRAWL_PATTERNS = ['ثبت مصرف', 'مصرف', 'دریافت جعبه', 'ارسال', 'درخواست', 'ورود کالا', 'موجودی', 'بیشتر', 'عملیات انبار'];
const MAX_DEPTH = 5;

const TAG_CANDIDATES = (sources: string[]) => {
  const res = sources.map(s => new RegExp(s));
  const visible = (el: Element) => {
    const r = el.getBoundingClientRect();
    const cs = getComputedStyle(el);
    return r.width > 1 && r.height > 1 && cs.visibility !== 'hidden' && cs.display !== 'none';
  };
  document.querySelectorAll('[data-uxcand]').forEach(e => e.removeAttribute('data-uxcand'));
  const els = [...document.querySelectorAll('a[href], [role="tab"]')].filter(visible) as HTMLElement[];
  let i = 0;
  const seen = new Set<string>();
  for (const el of els) {
    if (el.matches('[role="tab"][aria-selected="true"], [aria-current="page"]')) continue;
    const name = (el.getAttribute('aria-label') || el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim();
    if (!name || name.length > 120 || !res.some(r => r.test(name))) continue;
    if (el.matches('a[href]')) {
      const href = el.getAttribute('href') ?? '';
      if (!href || href.startsWith('http') || href.startsWith('mailto') || href.startsWith('tel') || el.getAttribute('target') === '_blank') continue;
    }
    if (seen.has(name)) continue;
    seen.add(name);
    el.setAttribute('data-uxcand', String(i));
    i++;
    if (i >= 8) break;
  }
  return i;
};

test('U0 audit: taps from «خانه» to each core task per role', async ({ browser }) => {
  test.skip(!process.env.DATABASE_URL || process.env.UX_SKIP_TAPS === '1', 'DATABASE_URL not set or taps skipped');
  fs.mkdirSync(OUT, { recursive: true });
  const tokens = await seedSessions();
  const report: {
    role: string;
    roleLabel: string;
    tasks: { key: string; label: string; taps: number | null; path: string[]; note?: string }[];
    graphSize: number;
  }[] = [];

  for (const role of activeRoles) {
    const ctx: BrowserContext = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'fa-IR', deviceScaleFactor: 1 });
    await ctx.addInitScript((t: string) => {
      try {
        localStorage.setItem('vet_token', t);
        localStorage.setItem('vet_theme', '');
      } catch {
        /* ignore */
      }
    }, tokens[role.key]);
    const page = await ctx.newPage();
    const graph = new Map<string, Edge[]>();
    const start = normUrl(new URL('/', process.env.BASE_URL || 'http://127.0.0.1:3000').toString(), role.key);
    const queue: { state: string; depth: number }[] = [{ state: start, depth: 0 }];
    graph.set(start, []);

    while (queue.length && graph.size < 70) {
      const node = queue.shift()!;
      if (node.depth >= MAX_DEPTH) continue;
      let count = 0;
      try {
        await page.goto(node.state, { waitUntil: 'domcontentloaded' });
        await settle(page);
        count = await page.evaluate(TAG_CANDIDATES, CRAWL_PATTERNS);
      } catch (e) {
        console.log(`[taps] ${role.key} ${node.state} failed: ${e instanceof Error ? e.message.split('\n')[0] : e}`);
        continue;
      }
      if (!count) console.log(`[taps] ${role.key} ${node.state} → 0 matching controls at ${page.url()}`);
      const edges: Edge[] = [];
      const viaNames: string[] = [];
      for (let i = 0; i < count; i++) {
        try {
          await page.goto(node.state, { waitUntil: 'domcontentloaded' });
          await settle(page);
          await page.evaluate(TAG_CANDIDATES, CRAWL_PATTERNS);
          const loc = page.locator(`[data-uxcand="${i}"]`).first();
          viaNames[i] = ((await loc.getAttribute('aria-label')) || (await loc.innerText()) || '').replace(/\s+/g, ' ').trim().slice(0, 60);
          await loc.click({ timeout: 2500 });
          await page.waitForTimeout(650);
          const to = normUrl(page.url(), role.key);
          if (to !== node.state && !edges.some(e => e.to === to)) edges.push({ to, via: viaNames[i] });
        } catch {
          /* a control that does not navigate is not a tap towards a task */
        }
      }
      const merged = graph.get(node.state) ?? [];
      for (const e of edges) {
        if (!merged.some(x => x.to === e.to)) merged.push(e);
        if (!graph.has(e.to)) {
          graph.set(e.to, []);
          queue.push({ state: e.to, depth: node.depth + 1 });
        }
      }
      graph.set(node.state, merged);
    }

    // shortest path from start for every reachable state
    const dist = new Map<string, { taps: number; path: string[] }>();
    dist.set(start, { taps: 0, path: [] });
    const bfs: string[] = [start];
    while (bfs.length) {
      const cur = bfs.shift()!;
      const d = dist.get(cur)!;
      for (const e of graph.get(cur) ?? []) {
        if (dist.has(e.to)) continue;
        dist.set(e.to, { taps: d.taps + 1, path: [...d.path, e.via] });
        bfs.push(e.to);
      }
    }
    const tasks = TASKS.filter(t => t.roles.includes(role.key)).map(t => {
      if (t.key === 'attendance') return { key: t.key, label: t.label, taps: null, path: [], note: 'قابلیت هنوز وجود ندارد (بخش H)' };
      let best: { taps: number; path: string[] } | null = null;
      for (const [state, d] of dist) {
        if (d.taps > 0 && t.target(state) && (!best || d.taps < best.taps)) best = d;
      }
      return best ? { key: t.key, label: t.label, taps: best.taps, path: best.path } : { key: t.key, label: t.label, taps: null, path: [], note: 'در عمق جستجو با کنترل‌های مجاز پیدا نشد' };
    });
    report.push({ role: role.key, roleLabel: role.label, tasks, graphSize: graph.size });
    console.log(`[taps] ${role.key}: ${tasks.map(t => `${t.key}=${t.taps ?? 'N/A'}`).join(' ')} (states=${graph.size})`);
    await ctx.close();
  }

  const file = path.join(OUT, 'taps.json');
  fs.writeFileSync(file, JSON.stringify({ generatedAt: new Date().toISOString(), patterns: CRAWL_PATTERNS, maxDepth: MAX_DEPTH, roles: report }, null, 1), 'utf8');
  console.log(`[taps] wrote ${file}`);
});

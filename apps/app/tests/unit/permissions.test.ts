import { describe, expect, it } from 'vitest';
import { allowedForBase, effectivePermissions, parsePermissions, PERMISSION_GROUPS, permissionsForBase } from '../../src/lib/permissions';
import { canSee, menuFor, pagesFor, permsOf, tabsFor } from '../../src/lib/nav';

const keys = (u: Parameters<typeof pagesFor>[0]) => pagesFor(u).map(p => p.key);

describe('permission matrix (C12)', () => {
  it('every permission belongs to exactly one group and base pattern lists are known roles', () => {
    const all = PERMISSION_GROUPS.flatMap(g => g.items.map(i => i.key));
    expect(new Set(all).size).toBe(all.length);
    for (const g of PERMISSION_GROUPS) for (const it of g.items) expect(it.base.length).toBeGreaterThan(0);
  });

  it('base ceilings: branch can never send or receive goods; viewer never writes; only admin manages the system', () => {
    const branch = allowedForBase('branch');
    expect(branch).toEqual(expect.arrayContaining(['consume', 'box-receive', 'scan', 'stock-view', 'request', 'notifications', 'guide']));
    for (const k of ['send', 'receive-goods', 'labels', 'items-manage', 'import', 'requests-review', 'reports', 'users-manage', 'roles-manage']) expect(branch).not.toContain(k);
    const viewer = allowedForBase('viewer');
    for (const k of ['consume', 'request', 'box-receive', 'send', 'receive-goods', 'users-manage', 'settings-manage']) expect(viewer).not.toContain(k);
    expect(viewer).toEqual(expect.arrayContaining(['stock-view', 'reports', 'map-view', 'purchasing', 'invoices']));
    expect(allowedForBase('admin')).toEqual(permissionsForBase('admin'));
    expect(allowedForBase('admin').length).toBe(27);
    expect(allowedForBase('keeper').length).toBe(19);
    expect(allowedForBase('branch').length).toBe(8);
    expect(allowedForBase('viewer').length).toBe(11);
    // Section H: every role may record its own attendance; only managers/viewers see reports; only admin manages points.
    expect(allowedForBase('branch')).toContain('attendance.self');
    expect(allowedForBase('branch')).not.toContain('attendance.view');
    expect(allowedForBase('branch')).not.toContain('attendance.manage');
    expect(allowedForBase('viewer')).toEqual(expect.arrayContaining(['attendance.self', 'attendance.view']));
    expect(allowedForBase('keeper')).toEqual(expect.arrayContaining(['attendance.self', 'attendance.view']));
    expect(allowedForBase('keeper')).not.toContain('attendance.manage');
  });

  it('granted set is intersected with the base ceiling (deny-by-default, unknown keys dropped)', () => {
    expect(effectivePermissions('branch', [])).toEqual([]);
    expect(effectivePermissions('branch', ['send', 'users-manage', 'bogus'])).toEqual([]);
    expect(effectivePermissions('branch', ['request'])).toEqual(['request']);
    expect(effectivePermissions('branch', ['scan', 'stock-view'])).toContain('scan');
    expect(effectivePermissions('keeper', ['send', 'scan'])).toEqual(['send', 'scan']);
    // an explicit matrix ignores the legacy ticks
    expect(effectivePermissions('branch', ['request'], { canConsume: true, canRequest: false })).toEqual(['request']);
  });

  it('legacy rows (no matrix) keep their old meaning: base pattern minus the switched-off ticks', () => {
    expect(effectivePermissions('branch', null, { canConsume: false, canRequest: true })).not.toContain('consume');
    expect(effectivePermissions('branch', null, { canConsume: false, canRequest: true })).toContain('request');
    expect(effectivePermissions('branch', null, { canConsume: false, canRequest: true })).toContain('box-receive');
    expect(effectivePermissions('branch', null, { canConsume: true, canRequest: false })).not.toContain('request');
    expect(effectivePermissions('branch', null)).toEqual(allowedForBase('branch'));
  });

  it('parsePermissions rejects malformed JSON instead of granting anything', () => {
    expect(parsePermissions(null)).toBeNull();
    expect(parsePermissions('')).toBeNull();
    expect(parsePermissions('{oops')).toBeNull();
    expect(parsePermissions('{"a":1}')).toBeNull();
    expect(parsePermissions('["scan","request",3]')).toEqual(['scan', 'request', '3']);
  });
});

describe('permission-driven navigation (C12)', () => {
  it('an explicit matrix hides pages whose permission was not granted', () => {
    expect(keys({ role: 'branch', permissions: ['scan'] })).toEqual(['scan', 'scan-diagnostics']);
    expect(keys({ role: 'branch', permissions: ['request'] })).toEqual(['request']);
    expect(keys({ role: 'branch', permissions: [] })).toEqual([]);
    expect(menuFor({ role: 'branch', permissions: [] })).toEqual([]);
    expect(tabsFor({ role: 'branch', permissions: [] }).map(t => t.label)).toEqual(['خانه', 'بیشتر']);
    expect(menuFor({ role: 'keeper', permissions: ['stock-view'] }).map(c => c.key)).toEqual(['ops']);
  });

  it('session permissions win over legacy ticks; without a matrix the ticks still decide', () => {
    expect(permsOf({ role: 'branch', canConsume: true, canRequest: true, permissions: ['scan'] })).toEqual(['scan']);
    expect(permsOf({ role: 'branch', canConsume: false, canRequest: true })).not.toContain('consume');
    expect(canSee({ roles: ['admin', 'keeper', 'branch', 'viewer'], perm: 'scan' }, { role: 'branch', permissions: ['scan'] })).toBe(true);
    expect(canSee({ roles: ['admin', 'keeper', 'branch', 'viewer'], perm: 'consume' }, { role: 'branch', permissions: ['scan'] })).toBe(false);
  });
});

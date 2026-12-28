import { describe, expect, it } from 'vitest';
import { CATEGORIES, PAGES, isActive, menuFor, normalizeFa, pagesFor, searchPages, tabsFor } from '../../src/lib/nav';

const keys = (u: Parameters<typeof pagesFor>[0]) => pagesFor(u).map(p => p.key);
const tabs = (u: Parameters<typeof tabsFor>[0]) => tabsFor(u).map(t => t.label);

describe('role-based navigation', () => {
  it('bottom bar per role, at most five items', () => {
    expect(tabs({ role: 'admin' })).toEqual(['خانه', 'انبارگردانی', 'اسکن', 'گزارش‌ها', 'بیشتر']);
    expect(tabs({ role: 'keeper' })).toEqual(['خانه', 'ورود کالا', 'ارسال', 'اسکن', 'بیشتر']);
    expect(tabs({ role: 'branch' })).toEqual(['خانه', 'ثبت مصرف', 'درخواست', 'اسکن', 'بیشتر']);
    expect(tabs({ role: 'viewer' })).toEqual(['خانه', 'انبارگردانی', 'گزارش‌ها', 'بیشتر']);
    for (const role of ['admin', 'keeper', 'branch', 'viewer'] as const) expect(tabsFor({ role }).length).toBeLessThanOrEqual(5);
  });

  it('dynamic roles follow canConsume / canRequest', () => {
    expect(tabs({ role: 'branch', canConsume: false, canRequest: true })).toEqual(['خانه', 'درخواست', 'اسکن', 'بیشتر']);
    expect(tabs({ role: 'branch', canConsume: true, canRequest: false })).toEqual(['خانه', 'ثبت مصرف', 'اسکن', 'بیشتر']);
    expect(keys({ role: 'branch', canConsume: false, canRequest: false })).not.toContain('use');
    expect(keys({ role: 'branch', canConsume: false, canRequest: false })).not.toContain('request');
  });

  it('viewer sees no write pages; only admin sees system management', () => {
    const v = keys({ role: 'viewer' });
    for (const k of ['receive', 'use', 'send', 'box-receive', 'request', 'requests', 'labels', 'items', 'users']) expect(v).not.toContain(k);
    expect(menuFor({ role: 'admin' }).map(c => c.key)).toEqual(['ops', 'supply', 'reports', 'admin']);
    for (const role of ['keeper', 'branch', 'viewer'] as const) expect(menuFor({ role }).map(c => c.key)).not.toContain('admin');
    expect(menuFor({ role: 'branch' }).flatMap(c => c.pages.map(p => p.key))).not.toContain('reports');
  });

  it('every page belongs to a known category and has a description', () => {
    const cats = new Set(CATEGORIES.map(c => c.key));
    for (const p of PAGES) {
      expect(cats.has(p.category)).toBe(true);
      expect(p.desc.length).toBeGreaterThan(3);
    }
  });

  it('search folds Arabic letters and digits and only returns allowed pages', () => {
    expect(normalizeFa('كاربران ۱۲')).toBe('کاربران 12');
    expect(searchPages({ role: 'admin' }, 'كاربر').map(p => p.key)).toContain('users');
    expect(searchPages({ role: 'keeper' }, 'کاربر').map(p => p.key)).not.toContain('users');
    expect(searchPages({ role: 'viewer' }, 'گزارش').map(p => p.key)).toContain('reports');
  });

  it('active state uses the path and the tab parameter', () => {
    expect(isActive({ to: '/stock' }, '/stock', {})).toBe(true);
    expect(isActive({ to: '/use' }, '/send', {})).toBe(false);
    expect(isActive({ to: '/send' }, '/send', {})).toBe(true);
    expect(isActive({ to: '/more' }, '/more/users', {})).toBe(false);
    expect(isActive({ to: '/' }, '/stock', {})).toBe(false);
  });
});

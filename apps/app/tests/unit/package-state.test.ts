import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { canTransition, transition, type PkgAction, type PkgStatus } from '../../src/lib/package-state';

const actions: PkgAction[] = ['box', 'unbox', 'send', 'receive', 'receiveMissing', 'consume', 'dispose', 'recall', 'countFound', 'countMissing'];
const today = new Date('2026-12-14T12:00:00Z');

describe('package state machine', () => {
  it('allows the documented transitions', () => {
    expect(transition({ status: 'active' }, 'box', today)).toBe('boxed');
    expect(transition({ status: 'boxed' }, 'send', today)).toBe('transit');
    expect(transition({ status: 'transit' }, 'receive', today)).toBe('active');
    expect(transition({ status: 'active' }, 'consume', today)).toBe('used');
    expect(transition({ status: 'missing' }, 'dispose', today)).toBe('disposed');
  });
  it('rejects illegal transitions', () => {
    expect(() => transition({ status: 'used' }, 'consume', today)).toThrow();
    expect(() => transition({ status: 'transit' }, 'consume', today)).toThrow();
    expect(() => transition({ status: 'disposed' }, 'recall', today)).toThrow();
  });
  it('blocks expired and recalled packages from consume/send', () => {
    expect(canTransition({ status: 'active', expiryDate: '2026-12-13' }, 'consume', today)).toBe(false);
    expect(canTransition({ status: 'active', expiryDate: '2026-12-14' }, 'consume', today)).toBe(true);
    expect(canTransition({ status: 'active', recallFlag: true }, 'box', today)).toBe(false);
  });
  it('property: once recalled, a package is never used or in transit', () => {
    fc.assert(
      fc.property(fc.array(fc.constantFrom(...actions), { maxLength: 40 }), seq => {
        let p: { status: PkgStatus; recallFlag: boolean } = { status: 'active', recallFlag: false };
        for (const a of seq) {
          if (!canTransition(p, a, today)) continue;
          const wasRecalled = p.recallFlag;
          const next = transition(p, a, today);
          p = { status: next, recallFlag: p.recallFlag || a === 'recall' };
          if (wasRecalled) expect(['used', 'transit', 'boxed']).not.toContain(p.status);
        }
      }),
    );
  });
});

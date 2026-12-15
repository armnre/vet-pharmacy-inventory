/** Single source of truth for package status transitions. */
export type PkgStatus = 'active' | 'boxed' | 'transit' | 'used' | 'disposed' | 'recalled' | 'missing';
export type PkgAction = 'box' | 'unbox' | 'send' | 'receive' | 'receiveMissing' | 'consume' | 'dispose' | 'recall' | 'countFound' | 'countMissing';

const TABLE: Record<PkgAction, { from: PkgStatus[]; to: PkgStatus }> = {
  box: { from: ['active'], to: 'boxed' },
  unbox: { from: ['boxed'], to: 'active' },
  send: { from: ['boxed'], to: 'transit' },
  receive: { from: ['transit'], to: 'active' },
  receiveMissing: { from: ['transit'], to: 'missing' },
  consume: { from: ['active'], to: 'used' },
  dispose: { from: ['active', 'missing', 'recalled'], to: 'disposed' },
  recall: { from: ['active', 'boxed', 'transit', 'missing'], to: 'recalled' },
  countFound: { from: ['missing'], to: 'active' },
  countMissing: { from: ['active', 'boxed', 'recalled'], to: 'missing' },
};

export class TransitionError extends Error {
  constructor(public from: string, public action: PkgAction) {
    super(`انتقال «${action}» از وضعیت «${from}» مجاز نیست`);
  }
}

export type PkgFacts = { status?: string; recallFlag?: boolean; expiryDate?: string };

/** Returns the next status or throws. Recalled/expired packages can never be consumed or sent. */
export function transition(p: PkgFacts, action: PkgAction, today = new Date()): PkgStatus {
  const from = (p.status ?? 'active') as PkgStatus;
  const rule = TABLE[action];
  if (!rule.from.includes(from)) throw new TransitionError(from, action);
  if ((action === 'consume' || action === 'send' || action === 'box') && (p.recallFlag || isExpired(p.expiryDate, today))) {
    throw new TransitionError(p.recallFlag ? 'recalled' : 'expired', action);
  }
  // A recalled package that turns up (count/receive) stays recalled.
  if (p.recallFlag && (action === 'receive' || action === 'countFound' || action === 'unbox')) return 'recalled';
  return rule.to;
}

export const canTransition = (p: PkgFacts, a: PkgAction, today?: Date) => {
  try {
    transition(p, a, today);
    return true;
  } catch {
    return false;
  }
};

export function isExpired(expiryDate: string | undefined, today = new Date()) {
  if (!expiryDate) return false;
  const t = new Date(today.toLocaleString('en-US', { timeZone: 'Asia/Tehran' }));
  const ymd = `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`;
  return expiryDate < ymd;
}

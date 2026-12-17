import { zite } from 'zitejs/db';

type TxClient = { transaction?: <R>(fn: () => Promise<R>) => Promise<R> };

/**
 * All-or-nothing writes. On PostgreSQL (standalone) every zite.* call inside fn runs in one
 * transaction on one connection. The Zite platform client has no transactions, so there fn just runs
 * (the previous behaviour, with compare-and-set guards on package status).
 */
export function inTransaction<R>(fn: () => Promise<R>): Promise<R> {
  const t = (zite as unknown as TxClient).transaction;
  return t ? t(fn) : fn();
}

/** True for a ZiteError (or anything shaped like one) with the given code. */
export const hasCode = (e: unknown, code: string) => typeof e === 'object' && e !== null && (e as { code?: unknown }).code === code;

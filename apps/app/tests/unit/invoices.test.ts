import { describe, expect, it } from 'vitest';
import { toIsoDate } from '../../src/lib/dates';
import { matchName } from '../../src/lib/invoices.server';

describe('invoice date parsing', () => {
  it('reads Jalali, Gregorian and month-only expiry dates', () => {
    expect(toIsoDate('1405/06/31')).toBe('2026-09-22');
    expect(toIsoDate('۱۴۰۵-۰۱-۰۱')).toBe('2026-03-21');
    expect(toIsoDate('2027/03/15')).toBe('2027-03-15');
    expect(toIsoDate('15/03/2027')).toBe('2027-03-15');
    expect(toIsoDate('03/2027')).toBe('2027-03-31');
    expect(toIsoDate('1405/12')).toBe(toIsoDate('1405/12/29'));
    expect(toIsoDate('')).toBe('');
    expect(toIsoDate('2027/13/01')).toBe('');
  });
});

describe('catalog matching', () => {
  const list = [
    { id: 'a', name: 'اکسی‌تتراسایکلین ۲۰٪' },
    { id: 'b', name: 'ایورمکتین تزریقی ۱٪' },
    { id: 'c', name: 'Enrofloxacin 10%' },
  ];
  it('matches close names and refuses weak ones', () => {
    expect(matchName('اكسي‌تتراسايكلين 20%', list)).toBe('a');
    expect(matchName('ايورمكتين تزريقي 1% ويال 50', list)).toBe('b');
    expect(matchName('enrofloxacin 10% 100ml', list)).toBe('c');
    expect(matchName('ویتامین AD3E', list)).toBe('');
  });
});

describe('invoice photo reading', () => {
  it('turns the model reply into normalized fields', async () => {
    const { vi } = await import('vitest');
    const { readInvoiceImage } = await import('../../src/lib/invoices.server');
    process.env.OCR_API_KEY = 'test';
    const reply = { invoiceNo: '۱۲۳۴', invoiceDate: '1405/09/20', supplierName: 'پخش البرز', discount: '۱۰,۰۰۰', tax: 0, total: 990000,
      lines: [{ name: 'ایورمکتین', batchNumber: 'iv-22', expiryDate: '1407/03', qty: '۱۰', unitPrice: 100000 }, { name: '', batchNumber: '' }] };
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(reply) } }] }))));
    const r = await readInvoiceImage('data:image/png;base64,AAAA');
    expect(r.invoiceNo).toBe('1234');
    expect(r.invoiceDate).toBe('2026-12-11');
    expect(r.discount).toBe(10000);
    expect(r.lines).toEqual([{ name: 'ایورمکتین', batchNumber: 'IV-22', expiryDate: toIsoDate('1407/03/31'), qty: 10, unitPrice: 100000 }]);
    vi.unstubAllGlobals();
  });
});

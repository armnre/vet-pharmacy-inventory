import { ZiteError } from 'zitejs/start';
import { normDigits } from './jalali';
import { toIsoDate } from './dates';
export { toIsoDate };

export type InvoiceLine = { itemId: string; itemName: string; invoiceName: string; batchId: string; batchNumber: string; expiryDate: string; count: number; unitPrice: number };

export function parseInvoiceLines(s?: string): InvoiceLine[] {
  try {
    const v = JSON.parse(s || '[]');
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}

export const FILE_RE = /^data:(image\/(?:jpeg|png|webp)|application\/pdf);base64,([A-Za-z0-9+/=]+)$/;
export const MAX_FILE_BYTES = 6 * 1024 * 1024;
export const fileBytes = (b64: string) => Math.floor((b64.length * 3) / 4);

/** Invoice photo reading uses any OpenAI-compatible vision endpoint (OpenAI, Gemini, or an in-country gateway). */
export const ocrConfigured = () => Boolean(process.env.OCR_API_KEY);

const norm = (s: string) =>
  normDigits(s)
    .toLowerCase()
    .replace(/[يى]/g, 'ی')
    .replace(/ك/g, 'ک')
    .replace(/\u200c/g, '').replace(/[\u064b-\u065f]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();

/** Best catalog match for a name read off an invoice; '' when nothing is convincing. */
export function matchName<T extends { id: string; name?: string }>(name: string, list: T[]): string {
  const q = norm(name);
  if (!q) return '';
  const qt = new Set(q.split(' '));
  let best = { id: '', score: 0 };
  for (const it of list) {
    const c = norm(it.name ?? '');
    if (!c) continue;
    if (c === q) return it.id;
    const ct = c.split(' ');
    const hit = ct.filter(t => qt.has(t)).length;
    let score = hit / Math.max(ct.length, qt.size);
    if (q.includes(c) || c.includes(q)) score = Math.max(score, 0.8);
    if (score > best.score) best = { id: it.id, score };
  }
  return best.score >= 0.5 ? best.id : '';
}

export type OcrResult = {
  invoiceNo: string;
  invoiceDate: string;
  supplierName: string;
  discount: number;
  tax: number;
  total: number;
  lines: { name: string; batchNumber: string; expiryDate: string; qty: number; unitPrice: number }[];
};

const PROMPT = `You read Iranian veterinary-pharmacy purchase invoices (فاکتور). Return ONLY JSON:
{"invoiceNo":string,"invoiceDate":string,"supplierName":string,"discount":number,"tax":number,"total":number,
 "lines":[{"name":string,"batchNumber":string,"expiryDate":string,"qty":number,"unitPrice":number}]}
Rules: one entry per invoice row; copy dates exactly as printed (Jalali or Gregorian); amounts as plain numbers in the
invoice currency (convert Rial to Toman only if the header says ریال: divide by 10); qty is the number of packages;
use "" or 0 when a value is not on the invoice. Never invent rows.`;

const num = (v: unknown) => {
  const n = Number(normDigits(String(v ?? '')).replace(/[^0-9.]/g, ''));
  return Number.isFinite(n) ? n : 0;
};

export async function readInvoiceImage(dataUrl: string): Promise<OcrResult> {
  const base = (process.env.OCR_API_BASE || 'https://api.openai.com/v1').replace(/\/+$/, '');
  let res: Response;
  try {
    res = await fetch(`${base}/chat/completions`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${process.env.OCR_API_KEY}` },
      body: JSON.stringify({
        model: process.env.OCR_MODEL || 'gpt-4o-mini',
        temperature: 0,
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: PROMPT },
          { role: 'user', content: [{ type: 'text', text: 'این فاکتور را بخوان.' }, { type: 'image_url', image_url: { url: dataUrl, detail: 'high' } }] },
        ],
      }),
      signal: AbortSignal.timeout(50_000),
    });
  } catch (e) {
    console.error('invoice OCR request failed', e);
    throw new ZiteError('BAD_REQUEST', 'سرویس خواندن فاکتور در دسترس نیست؛ اقلام را دستی وارد کنید');
  }
  if (!res.ok) {
    console.error('invoice OCR', res.status, (await res.text()).slice(0, 500));
    throw new ZiteError('BAD_REQUEST', 'خواندن فاکتور ناموفق بود؛ اقلام را دستی وارد کنید');
  }
  const body = (await res.json()) as { choices?: { message?: { content?: string } }[] };
  let j: Record<string, unknown> = {};
  try {
    const txt = body.choices?.[0]?.message?.content ?? '{}';
    j = JSON.parse(txt.slice(txt.indexOf('{'), txt.lastIndexOf('}') + 1));
  } catch {
    throw new ZiteError('BAD_REQUEST', 'متن فاکتور قابل خواندن نبود؛ عکس واضح‌تری بگیرید یا دستی وارد کنید');
  }
  const lines = Array.isArray(j.lines) ? (j.lines as Record<string, unknown>[]) : [];
  return {
    invoiceNo: normDigits(String(j.invoiceNo ?? '')).trim().slice(0, 60),
    invoiceDate: toIsoDate(String(j.invoiceDate ?? '')),
    supplierName: String(j.supplierName ?? '').trim().slice(0, 120),
    discount: num(j.discount),
    tax: num(j.tax),
    total: num(j.total),
    lines: lines.slice(0, 100).map(l => ({
      name: String(l.name ?? '').trim().slice(0, 160),
      batchNumber: normDigits(String(l.batchNumber ?? '')).trim().toUpperCase().slice(0, 60),
      expiryDate: toIsoDate(String(l.expiryDate ?? '')),
      qty: Math.max(0, Math.round(num(l.qty))),
      unitPrice: num(l.unitPrice),
    })).filter(l => l.name || l.batchNumber),
  };
}

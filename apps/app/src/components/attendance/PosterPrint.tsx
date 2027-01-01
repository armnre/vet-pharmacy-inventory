import { ArrowRight, Printer, TriangleAlert } from 'lucide-react';
import { Button } from '@project/components/ui/button';
import { Qr } from '../ui-bits';
import { qrMinSizeMm } from '../../lib/qr-geometry';
import type { PointRow } from './types';

export type PosterKind = 'a4' | 'a5' | 'label';

const QR_LEVEL = 'Q' as const;

/** What the poster QR carries: the public link when PUBLIC_BASE_URL is set, otherwise the raw code (in-app scanner only). */
export function posterPayload(point: Pick<PointRow, 'link' | 'code'>): string {
  return /^https?:\/\//i.test(point.link) ? point.link : point.code;
}

/**
 * Printable attendance poster rendered inline (not in a Radix Dialog, so the print CSS keeps it visible):
 * A4/A5 with a ≥80 mm QR, or a 70×70 mm door label. The QR side is checked against the module-size rule.
 */
export function PosterPrint({ point, kind, onBack }: { point: PointRow; kind: PosterKind; onBack: () => void }) {
  const page = kind === 'label' ? '@page { size: 70mm 70mm; margin: 0 }' : kind === 'a5' ? '@page { size: A5 portrait; margin: 8mm }' : '@page { size: A4; margin: 12mm }';
  const payload = posterPayload(point);
  const qrMm = kind === 'label' ? 48 : kind === 'a5' ? 100 : 110;
  const needMm = qrMinSizeMm(payload, QR_LEVEL);
  const tooSmall = qrMm + 0.05 < needMm;
  const relativeLink = !/^https?:\/\//i.test(point.link);
  const dir = point.direction === 'in' ? 'in' : point.direction === 'out' ? 'out' : 'both';
  const dirHeading = dir === 'in' ? 'ثبت ورود' : dir === 'out' ? 'ثبت خروج' : 'ثبت حضور و خروج';
  const dirHint = dir === 'in' ? 'دوربین اپ را روی این QR بگیرید؛ ورود شما ثبت می‌شود.' : dir === 'out' ? 'دوربین اپ را روی این QR بگیرید؛ خروج شما ثبت می‌شود.' : 'دوربین اپ را روی این QR بگیرید؛ حضور و خروج خودکار ثبت می‌شود.';
  return (
    <div>
      <style>{`@media print { ${page} }`}</style>
      <div className="no-print mb-4 flex flex-wrap items-center justify-between gap-2">
        <Button variant="outline" className="h-[52px] rounded-2xl" onClick={onBack}>
          <ArrowRight aria-hidden className="h-4 w-4" /> بازگشت
        </Button>
        <Button className="h-[52px] rounded-2xl" onClick={() => window.print()}>
          <Printer aria-hidden className="h-5 w-5" /> چاپ {kind === 'label' ? 'برچسب ۷۰×۷۰' : kind === 'a5' ? 'پوستر A5' : 'پوستر A4'}
        </Button>
      </div>
      {(relativeLink || tooSmall) && (
        <div role="alert" className="no-print mb-4 flex items-start gap-2 rounded-2xl border border-warning/30 bg-warning-soft p-3 text-sm leading-6 text-warning">
          <TriangleAlert aria-hidden className="mt-1 h-4 w-5 shrink-0" />
          <span>
            {relativeLink && (
              <span className="block">
                آدرس پایهٔ عمومی روی سرور تنظیم نشده است (PUBLIC_BASE_URL)؛ QR به‌جای لینک، کد خام «{point.code}» را دارد که فقط با اسکنر همین اپ خوانده می‌شود. برای لینک بازشدنی با دوربین گوشی، PUBLIC_BASE_URL را تنظیم کنید.
              </span>
            )}
            {tooSmall && (
              <span className="block">
                اندازهٔ QR ({qrMm} میلی‌متر) برای این کد کافی نیست؛ حداقل {needMm} میلی‌متر لازم است. اندازهٔ بزرگ‌تر (A4) چاپ کنید.
              </span>
            )}
          </span>
        </div>
      )}
      {kind === 'label' ? (
        <article dir="rtl" className="print-area mx-auto flex flex-col items-center justify-center gap-1 bg-white text-center text-black" style={{ width: '70mm', height: '70mm', padding: '3mm', breakInside: 'avoid' }}>
          <b style={{ fontSize: '11pt', lineHeight: 1.4 }}>{point.name}</b>
          <Qr text={payload} level={QR_LEVEL} style={{ width: `${qrMm}mm`, height: `${qrMm}mm` }} className="shrink-0" />
          <span style={{ fontSize: '8pt', lineHeight: 1.4 }}>{dir === 'in' ? 'ورود' : dir === 'out' ? 'خروج' : 'ورود و خروج'} · {point.locationName}</span>
        </article>
      ) : (
        <article
          dir="rtl"
          className="print-area mx-auto flex flex-col items-center gap-6 rounded-3xl bg-white p-6 text-center text-black shadow-sm print:rounded-none print:p-0 print:shadow-none"
          style={{ maxWidth: kind === 'a5' ? '148mm' : '210mm' }}
        >
          <div>
            <div style={{ fontSize: '14pt', lineHeight: 1.8 }}>{point.locationName}</div>
            <h2 style={{ fontSize: '26pt', fontWeight: 800, lineHeight: 1.4 }}>{point.name}</h2>
            <div style={{ fontSize: '16pt', lineHeight: 1.8 }}>{dirHeading}</div>
          </div>
          <Qr text={payload} level={QR_LEVEL} style={{ width: `${qrMm}mm`, height: `${qrMm}mm` }} className="shrink-0" />
          <div style={{ fontSize: '12.5pt', lineHeight: 2 }}>
            <div>{dirHint}</div>
            {!point.revokedAt && point.active ? null : <div>توجه: این نقطه غیرفعال است.</div>}
            <div dir="ltr" style={{ fontFamily: 'monospace', fontSize: '11pt', wordBreak: 'break-all' }}>
              {point.link}
            </div>
            <div dir="ltr" style={{ fontFamily: 'monospace', fontSize: '11pt', letterSpacing: '0.08em' }}>
              {point.code}
            </div>
          </div>
        </article>
      )}
    </div>
  );
}

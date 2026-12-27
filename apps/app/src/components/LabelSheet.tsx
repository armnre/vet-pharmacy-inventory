import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Printer, TriangleAlert } from 'lucide-react';
import { Button } from '@project/components/ui/button';
import { cn } from '@project/components/lib/utils';
import { isoToJalali, fa } from '../lib/jalali';
import { getSystemSettings } from '../lib/settings.functions';
import { useSession } from '../lib/session';
import { SETTINGS_DEFAULTS } from '../lib/constants';
import { A4_GAP_MM, A4_SHEET_W_MM, labelGeometry, qrLevelFor, qrMinSizeMm, type LabelTemplate } from '../lib/qr-geometry';
import { Qr } from './ui-bits';

export type PackageLabel = { qr: string; serial: string; manual: string };
type LabelSpec = { code: string; lines: string[] };

const mm = (v: number) => fa(String(v).replace('.', '٫'));
const COPIES = [1, 2, 3, 4, 5, 6, 8, 10];

/** Printable QR labels; size, A4 grid, fields, font and QR size come from system settings (C1/C2). */
export function LabelSheet(props: {
  itemName: string;
  batchNumber: string;
  batchCode: string;
  expiryDate: string;
  serials: PackageLabel[];
  manufacturer?: string;
  supplier?: string;
  hideBatchLabel?: boolean;
  /** Fixed copy count chosen by the caller (e.g. the reprint dialog); otherwise the sheet offers its own selector. */
  copies?: number;
  hideCopies?: boolean;
}) {
  const { itemName, batchNumber, batchCode, expiryDate, serials } = props;
  const { q } = useSession();
  const st = useQuery({ queryKey: ['settings'], queryFn: () => getSystemSettings({ data: { token: q.token } }), staleTime: 30_000 }).data ?? SETTINGS_DEFAULTS;
  const [tpl, setTpl] = useState<LabelTemplate>('a4');
  const [ownCopies, setOwnCopies] = useState(1);
  const copies = Math.max(1, Math.min(20, props.copies ?? ownCopies));
  const maker = st.labelShowManufacturer && props.manufacturer ? props.manufacturer : '';
  const w = st.labelWidthMm;
  const h = st.labelHeightMm;
  const margin = Math.min(25, Math.max(0, st.labelMarginMm));
  const geo = labelGeometry(tpl, w, h, st.labelColumns, { rows: st.labelRows, marginMm: margin, qrMm: st.labelQrMm });
  const side = geo.side;
  const clamped = st.labelQrMm > 0 && st.labelQrMm > geo.maxSide + 0.05;
  const expiryLine = st.labelShowExpiry ? `انقضا ${isoToJalali(expiryDate)}` : '';
  const common = [st.labelShowItem ? itemName : '', maker, st.labelShowBatch ? `بچ ${batchNumber}` : ''];
  const baseSpecs: LabelSpec[] = [
    ...(props.hideBatchLabel ? [] : [{ code: batchCode, lines: ['QR بچ', ...common, expiryLine] }]),
    ...serials.map(s => ({
      code: s.qr,
      lines: [s.serial, ...common, expiryLine, st.labelShowManual ? `کد دستی ${s.manual}` : ''],
    })),
  ];
  const specs: LabelSpec[] = baseSpecs.flatMap(spec => Array.from({ length: copies }, () => spec));
  const minNeeded = Math.max(0, ...baseSpecs.map(s => qrMinSizeMm(s.code, qrLevelFor(side))));
  const tooSmall = side + 0.05 < minNeeded;
  const perPage = Math.max(1, st.labelColumns * st.labelRows);
  const pages: LabelSpec[][] = [];
  if (tpl === 'a4') for (let i = 0; i < specs.length; i += perPage) pages.push(specs.slice(i, i + perPage));
  return (
    <div className="mt-6">
      <style>{tpl === 'roll' ? `@media print { @page { size: ${w}mm ${h}mm; margin: 0 } }` : `@media print { @page { size: A4; margin: ${st.labelMarginMm}mm } }`}</style>
      <div className="no-print mb-3 flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-bold">برچسب‌ها ({fa(specs.length)})</h3>
        <div className="flex flex-wrap items-center gap-2">
          {!props.hideCopies && props.copies === undefined && (
            <label className="flex items-center gap-1 text-xs text-muted-foreground">
              تعداد نسخه
              <select aria-label="تعداد نسخه" value={copies} onChange={e => setOwnCopies(Number(e.target.value))} className="h-11 rounded-xl border border-input bg-card px-2 text-sm">
                {COPIES.map(n => <option key={n} value={n}>{fa(n)}</option>)}
              </select>
            </label>
          )}
          <Button variant={tpl === 'a4' ? 'default' : 'outline'} size="sm" className="min-h-11" onClick={() => setTpl('a4')}>A4 چندتایی</Button>
          <Button variant={tpl === 'roll' ? 'default' : 'outline'} size="sm" className="min-h-11" onClick={() => setTpl('roll')}>برچسب {fa(w)}×{fa(h)} میلی‌متر</Button>
          <Button onClick={() => window.print()} className="h-[52px] rounded-2xl">
            <Printer className="h-5 w-5" /> چاپ
          </Button>
        </div>
      </div>
      {clamped && (
        <div role="alert" className="no-print mb-3 flex items-start gap-2 rounded-xl bg-amber-100 p-3 text-sm leading-6 text-amber-950">
          <TriangleAlert className="mt-0.5 h-5 w-5 shrink-0" aria-hidden />
          <span>
            اندازهٔ QR انتخابی ({mm(st.labelQrMm)} میلی‌متر) در این چیدمان جا نمی‌شود و به {mm(side)} میلی‌متر کاهش یافت. اندازهٔ برچسب را بزرگ‌تر کنید یا ستون/ردیف A4 را کم کنید.
          </span>
        </div>
      )}
      {tooSmall && (
        <div role="alert" className="no-print mb-3 flex items-start gap-2 rounded-xl bg-amber-100 p-3 text-sm leading-6 text-amber-950">
          <TriangleAlert className="mt-0.5 h-5 w-5 shrink-0" aria-hidden />
          <span>
            ممکن است خوانده نشود: QR در این اندازه {mm(side)} میلی‌متر است، ولی برای این کد حداقل {mm(minNeeded)} میلی‌متر لازم است (هر خانه حداقل ۰٫۴ میلی‌متر). اندازهٔ برچسب را بزرگ‌تر کنید، اندازهٔ QR را بیشتر کنید یا تعداد ستون/ردیف A4 را کم کنید. پیش‌نمایش زیر همان چاپ واقعی است.
          </span>
        </div>
      )}
      {tpl === 'a4' ? (
        <div className="label-sheet overflow-x-auto print:overflow-visible">
          {pages.map((page, pi) => (
            <div
              key={pi}
              className="label-page mx-auto grid break-after-page last:break-after-auto print:mx-0"
              style={{ width: `${A4_SHEET_W_MM - 2 * margin}mm`, gridTemplateColumns: `repeat(${st.labelColumns}, minmax(0, 1fr))`, gridAutoRows: `${geo.rowH}mm`, gap: `${A4_GAP_MM}mm` }}
              data-page={pi + 1}
            >
              {page.map((spec, i) => <Label key={`${spec.code}-${pi}-${i}`} spec={spec} roll={false} w={w} h={h} rowH={geo.rowH} side={side} fontPx={st.labelFontPx} />)}
            </div>
          ))}
        </div>
      ) : (
        <div className="label-sheet flex flex-col items-start">
          {specs.map((spec, i) => <Label key={`${spec.code}-${i}`} spec={spec} roll w={w} h={h} rowH={h} side={side} fontPx={st.labelFontPx} />)}
        </div>
      )}
    </div>
  );
}

function Label({ spec, roll, w, h, rowH, side, fontPx }: { spec: LabelSpec; roll: boolean; w: number; h: number; rowH: number; side: number; fontPx: number }) {
  return (
    <div
      className={cn(
        'label flex items-center gap-1.5 overflow-hidden rounded-lg border border-neutral-400 bg-white p-[2mm] text-black',
        roll ? 'break-after-page break-inside-avoid last:break-after-auto' : 'break-inside-avoid',
      )}
      style={{ fontSize: `${fontPx}px`, lineHeight: 1.25, ...(roll ? { width: `${w}mm`, height: `${h}mm` } : { height: `${rowH}mm` }) }}
    >
      <Qr text={spec.code} level={qrLevelFor(side)} className="shrink-0" style={{ width: `${side}mm`, height: `${side}mm`, maxWidth: '100%' }} />
      <div className="min-w-0 flex-1">
        {spec.lines.filter(Boolean).map((l, i) => (
          <div key={i} className={cn('truncate', i === 0 || l.startsWith('کد دستی') ? 'font-mono font-bold' : '')} dir={i === 0 ? 'ltr' : undefined}>
            {l}
          </div>
        ))}
      </div>
    </div>
  );
}

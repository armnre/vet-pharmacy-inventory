import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Printer, TriangleAlert } from 'lucide-react';
import { Button } from '@project/components/ui/button';
import { cn } from '@project/components/lib/utils';
import { isoToJalali, fa } from '../lib/jalali';
import { getSystemSettings } from '../lib/settings.functions';
import { useSession } from '../lib/session';
import { SETTINGS_DEFAULTS } from '../lib/constants';
import { A4_GAP_MM, qrLevelFor, qrMinSizeMm, qrSideMm, type LabelTemplate } from '../lib/qr-geometry';
import { Qr } from './ui-bits';

export type PackageLabel = { qr: string; serial: string; manual: string };
type LabelSpec = { code: string; lines: string[] };

const mm = (v: number) => fa(String(v).replace('.', '٫'));

/** Printable QR labels; size, columns and manufacturer line come from system settings. */
export function LabelSheet(props: {
  itemName: string;
  batchNumber: string;
  batchCode: string;
  expiryDate: string;
  serials: PackageLabel[];
  manufacturer?: string;
  supplier?: string;
  hideBatchLabel?: boolean;
}) {
  const { itemName, batchNumber, batchCode, expiryDate, serials } = props;
  const { q } = useSession();
  const st = useQuery({ queryKey: ['settings'], queryFn: () => getSystemSettings({ data: { token: q.token } }), staleTime: 30_000 }).data ?? SETTINGS_DEFAULTS;
  const [tpl, setTpl] = useState<LabelTemplate>('a4');
  const maker = st.labelShowManufacturer && props.manufacturer ? props.manufacturer : '';
  const w = st.labelWidthMm;
  const h = st.labelHeightMm;
  const side = qrSideMm(tpl, w, h, st.labelColumns);
  const specs: LabelSpec[] = [
    ...(props.hideBatchLabel ? [] : [{ code: batchCode, lines: ['QR بچ', itemName, maker, `بچ ${batchNumber}`, isoToJalali(expiryDate)] }]),
    ...serials.map(s => ({ code: s.qr, lines: [s.serial, itemName, maker, `بچ ${batchNumber}`, `انقضا ${isoToJalali(expiryDate)}`, `کد دستی ${s.manual}`] })),
  ];
  const minNeeded = Math.max(0, ...specs.map(s => qrMinSizeMm(s.code, qrLevelFor(side))));
  const tooSmall = side + 0.05 < minNeeded;
  return (
    <div className="mt-6">
      <style>{tpl === 'roll' ? `@media print { @page { size: ${w}mm ${h}mm; margin: 0 } }` : '@media print { @page { size: A4; margin: 6mm } }'}</style>
      <div className="no-print mb-3 flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-bold">برچسب‌ها ({fa(specs.length)})</h3>
        <div className="flex flex-wrap gap-2">
          <Button variant={tpl === 'a4' ? 'default' : 'outline'} size="sm" onClick={() => setTpl('a4')}>A4 چندتایی</Button>
          <Button variant={tpl === 'roll' ? 'default' : 'outline'} size="sm" onClick={() => setTpl('roll')}>برچسب {fa(w)}×{fa(h)} میلی‌متر</Button>
          <Button onClick={() => window.print()} className="h-[52px] rounded-2xl">
            <Printer className="h-5 w-5" /> چاپ
          </Button>
        </div>
      </div>
      {tooSmall && (
        <div role="alert" className="no-print mb-3 flex items-start gap-2 rounded-xl bg-amber-100 p-3 text-sm leading-6 text-amber-950">
          <TriangleAlert className="mt-0.5 h-5 w-5 shrink-0" aria-hidden />
          <span>
            ممکن است خوانده نشود: QR در این اندازه {mm(side)} میلی‌متر است، ولی برای این کد حداقل {mm(minNeeded)} میلی‌متر لازم است (هر خانه حداقل ۰٫۴ میلی‌متر). اندازه‌ی برچسب را بزرگ‌تر کنید یا تعداد ستون‌های A4 را کم کنید. پیش‌نمایش زیر همان چاپ واقعی است.
          </span>
        </div>
      )}
      <div
        className={cn('label-sheet', tpl === 'a4' ? 'grid' : 'flex flex-col items-start')}
        style={tpl === 'a4' ? { gridTemplateColumns: `repeat(${st.labelColumns}, minmax(0, 1fr))`, gap: `${A4_GAP_MM}mm` } : undefined}
      >
        {specs.map((spec, i) => (
          <Label key={`${spec.code}-${i}`} spec={spec} tpl={tpl} w={w} h={h} side={side} />
        ))}
      </div>
    </div>
  );
}

function Label({ spec, tpl, w, h, side }: { spec: LabelSpec; tpl: LabelTemplate; w: number; h: number; side: number }) {
  const roll = tpl === 'roll';
  return (
    <div
      className={cn(
        'label overflow-hidden rounded-lg border border-neutral-400 bg-white text-black',
        roll ? 'flex break-after-page break-inside-avoid items-center gap-2 p-[2mm] text-[9px] leading-4 last:break-after-auto' : 'flex flex-col items-center break-inside-avoid p-[2mm] text-center text-[10px] leading-4',
      )}
      style={roll ? { width: `${w}mm`, height: `${h}mm` } : undefined}
    >
      <Qr text={spec.code} level={qrLevelFor(side)} className={roll ? 'shrink-0' : 'mb-0.5 shrink-0'} style={{ width: `${side}mm`, maxWidth: '100%' }} />
      <div className={cn('min-w-0', roll ? 'flex-1' : 'w-full')}>
        {spec.lines.filter(Boolean).map((l, i) => (
          <div key={i} className={cn('truncate', i === 0 || l.startsWith('کد دستی') ? 'font-mono font-bold' : '')} dir={i === 0 ? 'ltr' : undefined}>
            {l}
          </div>
        ))}
      </div>
    </div>
  );
}

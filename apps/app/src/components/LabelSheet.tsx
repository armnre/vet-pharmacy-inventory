import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Printer } from 'lucide-react';
import { Button } from '@project/components/ui/button';
import { cn } from '@project/components/lib/utils';
import { isoToJalali } from '../lib/jalali';
import { getSystemSettings } from '../lib/settings.functions';
import { useSession } from '../lib/session';
import { SETTINGS_DEFAULTS } from '../lib/constants';
import { Qr } from './ui-bits';

export type PackageLabel = { qr: string; serial: string; manual: string };
type Template = 'a4' | 'roll';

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
  const [tpl, setTpl] = useState<Template>('a4');
  const maker = st.labelShowManufacturer && props.manufacturer ? props.manufacturer : '';
  const w = st.labelWidthMm;
  const h = st.labelHeightMm;
  return (
    <div className="mt-6">
      {tpl === 'roll' && <style>{`@media print { @page { size: ${w}mm ${h}mm; margin: 0 } }`}</style>}
      <div className="no-print mb-3 flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-bold">برچسب‌ها ({serials.length + (props.hideBatchLabel ? 0 : 1)})</h3>
        <div className="flex flex-wrap gap-2">
          <Button variant={tpl === 'a4' ? 'default' : 'outline'} size="sm" onClick={() => setTpl('a4')}>A4 چندتایی</Button>
          <Button variant={tpl === 'roll' ? 'default' : 'outline'} size="sm" onClick={() => setTpl('roll')}>برچسب {w}×{h} میلی‌متر</Button>
          <Button onClick={() => window.print()} className="h-10 rounded-2xl">
            <Printer className="h-5 w-5" /> چاپ
          </Button>
        </div>
      </div>
      <div className={cn('label-sheet', tpl === 'a4' ? 'grid gap-2' : 'flex flex-col items-start gap-2')} style={tpl === 'a4' ? { gridTemplateColumns: `repeat(${st.labelColumns}, minmax(0, 1fr))` } : undefined}>
        {!props.hideBatchLabel && <Label tpl={tpl} w={w} h={h} code={batchCode} lines={['QR بچ', itemName, maker, `بچ ${batchNumber}`, isoToJalali(expiryDate)]} />}
        {serials.map(s => (
          <Label key={s.qr} tpl={tpl} w={w} h={h} code={s.qr} lines={[s.serial, itemName, maker, `بچ ${batchNumber}`, `انقضا ${isoToJalali(expiryDate)}`, `کد دستی ${s.manual}`]} />
        ))}
      </div>
    </div>
  );
}

function Label({ code, lines, tpl, w, h }: { code: string; lines: string[]; tpl: Template; w: number; h: number }) {
  const small = tpl === 'roll';
  return (
    <div
      className={cn('label overflow-hidden rounded-lg border border-neutral-400 bg-white p-2 text-black', small ? 'flex items-center gap-2 break-after-page text-[9px] leading-4' : 'text-center text-[11px] leading-5')}
      style={small ? { width: `${w}mm`, height: `${h}mm` } : undefined}
    >
      <Qr text={code} className={small ? 'h-full w-auto shrink-0' : 'mx-auto mb-1 w-24'} />
      <div className="min-w-0">
        {lines.filter(Boolean).map((l, i) => (
          <div key={i} className={i === 0 || l.startsWith('کد دستی') ? 'font-mono font-bold' : ''} dir={i === 0 ? 'ltr' : undefined}>
            {l}
          </div>
        ))}
      </div>
    </div>
  );
}

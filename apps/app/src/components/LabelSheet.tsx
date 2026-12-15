import { useState } from 'react';
import { Printer } from 'lucide-react';
import { Button } from '@project/components/ui/button';
import { cn } from '@project/components/lib/utils';
import { isoToJalali } from '../lib/jalali';
import { Qr } from './ui-bits';

export type PackageLabel = { qr: string; serial: string; manual: string };
type Template = 'a4' | '50x30' | '70x40';
const TEMPLATES: { id: Template; name: string }[] = [
  { id: 'a4', name: 'A4 چندتایی' },
  { id: '50x30', name: '۵۰×۳۰ میلی‌متر' },
  { id: '70x40', name: '۷۰×۴۰ میلی‌متر' },
];

export function LabelSheet(props: {
  itemName: string;
  batchNumber: string;
  batchCode: string;
  expiryDate: string;
  serials: PackageLabel[];
  onPrint?: (template: Template) => void;
}) {
  const { itemName, batchNumber, batchCode, expiryDate, serials } = props;
  const [tpl, setTpl] = useState<Template>('a4');
  const print = () => {
    props.onPrint?.(tpl);
    window.print();
  };
  return (
    <div className="mt-6">
      {tpl !== 'a4' && <style>{`@media print { @page { size: ${tpl.replace('x', 'mm ')}mm; margin: 0 } }`}</style>}
      <div className="no-print mb-3 flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-bold">برچسب‌ها ({serials.length + 1})</h3>
        <div className="flex flex-wrap gap-2">
          {TEMPLATES.map(t => (
            <Button key={t.id} variant={tpl === t.id ? 'default' : 'outline'} size="sm" onClick={() => setTpl(t.id)}>
              {t.name}
            </Button>
          ))}
          <Button onClick={print} className="h-10 rounded-2xl">
            <Printer className="h-5 w-5" /> چاپ
          </Button>
        </div>
      </div>
      <div className={cn('label-sheet', tpl === 'a4' ? 'grid grid-cols-[repeat(auto-fill,minmax(140px,1fr))] gap-2' : 'flex flex-col items-start gap-2')}>
        <Label tpl={tpl} code={batchCode} lines={['QR بچ', itemName, `بچ ${batchNumber}`, isoToJalali(expiryDate)]} />
        {serials.map(s => (
          <Label key={s.qr} tpl={tpl} code={s.qr} lines={[s.serial, itemName, `بچ ${batchNumber}`, `انقضا ${isoToJalali(expiryDate)}`, `کد دستی ${s.manual}`]} />
        ))}
      </div>
    </div>
  );
}

const SIZE: Record<Template, string> = { a4: '', '50x30': 'h-[30mm] w-[50mm] break-after-page', '70x40': 'h-[40mm] w-[70mm] break-after-page' };

function Label({ code, lines, tpl }: { code: string; lines: string[]; tpl: Template }) {
  const small = tpl !== 'a4';
  return (
    <div className={cn('label overflow-hidden rounded-lg border border-neutral-400 bg-white p-2 text-black', small ? 'flex items-center gap-2 text-[9px] leading-4' : 'text-center text-[11px] leading-5', SIZE[tpl])}>
      <Qr text={code} className={small ? 'h-full w-auto shrink-0' : 'mx-auto mb-1 w-24'} />
      <div className="min-w-0">
        {lines.map((l, i) => (
          <div key={i} className={i === 0 || l.startsWith('کد دستی') ? 'font-mono font-bold' : ''} dir={i === 0 ? 'ltr' : undefined}>
            {l}
          </div>
        ))}
      </div>
    </div>
  );
}

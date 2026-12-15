import { Printer } from 'lucide-react';
import { Button } from '@project/components/ui/button';
import { isoToJalali } from '../lib/jalali';
import { Qr } from './ui-bits';

export function LabelSheet({ itemName, batchNumber, batchCode, expiryDate, serials }: { itemName: string; batchNumber: string; batchCode: string; expiryDate: string; serials: string[] }) {
  return (
    <div className="mt-6">
      <div className="no-print mb-3 flex items-center justify-between">
        <h3 className="font-bold">برچسب‌ها</h3>
        <Button onClick={() => window.print()} className="h-12 rounded-2xl">
          <Printer className="h-5 w-5" /> چاپ برچسب‌ها
        </Button>
      </div>
      <div className="label-sheet grid grid-cols-[repeat(auto-fill,minmax(140px,1fr))] gap-2">
        <Label code={batchCode} lines={['QR بچ', itemName, `بچ ${batchNumber}`, isoToJalali(expiryDate)]} />
        {serials.map(s => (
          <Label key={s} code={s} lines={[s.split('.')[0], itemName, `بچ ${batchNumber}`, `انقضا ${isoToJalali(expiryDate)}`]} />
        ))}
      </div>
    </div>
  );
}

function Label({ code, lines }: { code: string; lines: string[] }) {
  return (
    <div className="label rounded-lg border border-neutral-400 bg-white p-2 text-center text-[11px] leading-5 text-black">
      <Qr text={code} className="mx-auto mb-1 w-24" />
      {lines.map((l, i) => (
        <div key={i} className={i === 0 ? 'font-mono font-bold' : ''} dir={i === 0 ? 'ltr' : undefined}>
          {l}
        </div>
      ))}
    </div>
  );
}

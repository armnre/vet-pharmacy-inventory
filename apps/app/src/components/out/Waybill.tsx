import { useQuery } from '@tanstack/react-query';
import { Printer } from 'lucide-react';
import { Button } from '@project/components/ui/button';
import { getWaybill } from '../../lib/shipping.functions';
import { useSession } from '../../lib/session';
import { fa, isoToJalali } from '../../lib/jalali';
import { SHIP_STATUS } from '../../lib/constants';
import { Qr } from '../ui-bits';
import { ListSkeleton } from '../RoleGate';
import { ErrorState } from '../ds';

/** A4 waybill ("حواله خروج") with the box QR: what the receiver scans. Printing again is logged. */
export function Waybill({ shipmentId, reprint, onClose }: { shipmentId: string; reprint?: boolean; onClose: () => void }) {
  const { q } = useSession();
  const w = useQuery({ queryKey: ['shipments', 'waybill', shipmentId, reprint], queryFn: () => getWaybill({ data: { ...q, shipmentId, reprint } }), staleTime: Infinity });
  if (w.isError) return <ErrorState onRetry={() => w.refetch()} />;
  if (!w.data) return <ListSkeleton />;
  const d = w.data;
  return (
    <div className="space-y-3">
      <style>{'@media print { @page { size: A4; margin: 12mm } }'}</style>
      <div className="no-print flex gap-2">
        <Button className="h-[52px] flex-1 rounded-2xl" onClick={() => window.print()}><Printer className="h-5 w-5" /> چاپ حواله</Button>
        <Button variant="outline" className="h-[52px] flex-1 rounded-2xl" onClick={onClose}>بازگشت</Button>
      </div>
      <article className="print-area rounded-2xl border border-border bg-card p-4 text-card-foreground print:border-0 print:p-0">
        <header className="flex items-start justify-between gap-4 border-b border-border pb-3">
          <div className="min-w-0 space-y-1 text-sm">
            <h2 className="text-lg font-bold">حواله خروج</h2>
            <div>شماره: <b dir="ltr" className="font-mono">{d.waybill}</b> · {SHIP_STATUS[d.status] ?? d.status}</div>
            <div>تاریخ: {d.date}</div>
            <div>مبدا: <b>{d.from}</b> ← مقصد: <b>{d.to}</b></div>
            <div>فرستنده: {d.sender}</div>
            {d.recipient && <div>تحویل‌گیرنده: {d.recipient}</div>}
            {d.receiver && <div>دریافت‌کننده: {d.receiver}</div>}
            {d.note && <div>توضیح: {d.note}</div>}
          </div>
          <Qr text={d.qr} className="h-28 w-28 shrink-0" />
        </header>
        <div className="overflow-x-auto">
          <table className="mt-3 w-full text-sm">
            <thead><tr className="border-b border-border text-right"><th className="py-1">دارو</th><th>شرکت سازنده</th><th>بچ</th><th>تامین‌کننده</th><th>انقضا</th><th>تعداد</th></tr></thead>
            <tbody>
              {d.lines.map(l => (
                <tr key={l.item + l.batch} className="border-b border-border/60">
                  <td className="py-1">{l.item}</td><td>{l.maker || '—'}</td><td dir="ltr" className="font-mono">{l.batch}</td><td>{l.supplier || '—'}</td><td>{isoToJalali(l.expiry)}</td><td>{fa(l.count)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot><tr><td colSpan={5} className="py-1 font-semibold">جمع بسته‌ها</td><td className="font-semibold">{fa(d.total)}</td></tr></tfoot>
          </table>
        </div>
        <div className="mt-8 grid grid-cols-2 gap-6 text-sm"><div>امضای فرستنده:</div><div>امضای گیرنده:</div></div>
      </article>
    </div>
  );
}

import { useMutation, useQuery } from '@tanstack/react-query';
import { toast } from 'sonner';
import { FileText, Image as ImageIcon } from 'lucide-react';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@project/components/ui/dialog';
import { getInvoiceFile, listInvoiceFiles, type listInvoices } from '../../lib/invoices.functions';
import { useSession } from '../../lib/session';
import { dateTimeFa, fa, isoToJalali } from '../../lib/jalali';

export const money = (n: number) => fa(Math.round(n).toLocaleString('en-US'));
type Inv = Awaited<ReturnType<typeof listInvoices>>[number];

function openDataUrl(dataUrl: string) {
  const [head, b64] = dataUrl.split(',');
  const mime = /data:([^;]+)/.exec(head)?.[1] ?? 'application/octet-stream';
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  window.open(URL.createObjectURL(new Blob([bytes], { type: mime })), '_blank', 'noopener');
}

export function InvoiceDetail({ inv, onClose }: { inv: Inv | null; onClose: () => void }) {
  const { q } = useSession();
  const files = useQuery({ queryKey: ['invoices', 'files', inv?.id], enabled: Boolean(inv), queryFn: () => listInvoiceFiles({ data: { token: q.token, id: inv!.id } }) });
  const open = useMutation({ mutationFn: (id: string) => getInvoiceFile({ data: { token: q.token, id } }), onSuccess: f => openDataUrl(f.data), onError: e => toast.error(e.message) });
  return (
    <Dialog open={Boolean(inv)} onOpenChange={o => !o && onClose()}>
      <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
        {inv && (
          <>
            <DialogHeader><DialogTitle>رسید #{fa(inv.receiptNo)} · فاکتور {fa(inv.invoiceNo)}</DialogTitle></DialogHeader>
            <div className="grid grid-cols-2 gap-2 text-sm">
              <div><span className="text-muted-foreground">تامین‌کننده: </span>{inv.supplierName}</div>
              <div><span className="text-muted-foreground">تاریخ فاکتور: </span>{isoToJalali(inv.invoiceDate)}</div>
              <div><span className="text-muted-foreground">انبار: </span>{inv.locationName}</div>
              <div><span className="text-muted-foreground">ثبت: </span>{inv.staffName} · {dateTimeFa(inv.createdAt)}</div>
            </div>
            <div className="overflow-x-auto rounded-xl border">
              <table className="w-full min-w-[520px] text-sm">
                <thead className="bg-muted text-xs"><tr><th className="p-2 text-right">دارو</th><th className="p-2">بچ</th><th className="p-2">انقضا</th><th className="p-2">تعداد</th><th className="p-2">فی</th><th className="p-2">جمع</th></tr></thead>
                <tbody>
                  {inv.lines.map((l, i) => (
                    <tr key={i} className="border-t">
                      <td className="p-2">{l.itemName}{l.invoiceName && l.invoiceName !== l.itemName && <div className="text-[11px] text-muted-foreground">{l.invoiceName}</div>}</td>
                      <td className="p-2 text-center font-mono" dir="ltr">{l.batchNumber}</td>
                      <td className="p-2 text-center">{isoToJalali(l.expiryDate)}</td>
                      <td className="p-2 text-center">{fa(l.count)}</td>
                      <td className="p-2 text-center">{money(l.unitPrice)}</td>
                      <td className="p-2 text-center">{money(l.count * l.unitPrice)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="space-y-1 rounded-xl bg-secondary/60 p-3 text-sm">
              <div className="flex justify-between"><span>جمع اقلام</span><span>{money(inv.subtotal)}</span></div>
              {inv.discount > 0 && <div className="flex justify-between"><span>تخفیف</span><span>− {money(inv.discount)}</span></div>}
              {inv.tax > 0 && <div className="flex justify-between"><span>مالیات و عوارض</span><span>{money(inv.tax)}</span></div>}
              <div className="flex justify-between font-bold"><span>مبلغ نهایی</span><span>{money(inv.total)} تومان</span></div>
            </div>
            {inv.note && <p className="text-sm">{inv.note}</p>}
            {inv.fileCount > 0 && (
              <div className="flex flex-wrap gap-2">
                {(files.data ?? []).map(f => (
                  <button key={f.id} type="button" disabled={open.isPending} onClick={() => open.mutate(f.id)} className="flex items-center gap-1 rounded-xl border px-3 py-2 text-sm">
                    {f.mimeType === 'application/pdf' ? <FileText className="h-4 w-4" /> : <ImageIcon className="h-4 w-4" />} {f.name}
                  </button>
                ))}
              </div>
            )}
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

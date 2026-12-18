import { createFileRoute } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { Search } from 'lucide-react';
import { Input } from '@project/components/ui/input';
import { listInvoices } from '../../../lib/invoices.functions';
import { useSession } from '../../../lib/session';
import { fa, isoToJalali, normDigits } from '../../../lib/jalali';
import { BackHeader } from '../../../components/BackHeader';
import { ListSkeleton, RoleGate } from '../../../components/RoleGate';
import { ErrorState } from '../../../components/ds';
import { Card, Empty, Tag } from '../../../components/ui-bits';
import { InvoiceDetail, money } from '../../../components/invoice/InvoiceDetail';

export const Route = createFileRoute('/_app/more/invoices')({
  component: () => (
    <RoleGate roles={['admin', 'keeper', 'viewer']}>
      <Invoices />
    </RoleGate>
  ),
});

type Inv = Awaited<ReturnType<typeof listInvoices>>[number];

function Invoices() {
  const { q } = useSession();
  const list = useQuery({ queryKey: ['invoices', 'list'], queryFn: () => listInvoices({ data: { token: q.token } }) });
  const [search, setSearch] = useState('');
  const [open, setOpen] = useState<Inv | null>(null);
  const rows = useMemo(() => {
    const s = normDigits(search).trim().toLowerCase();
    if (!s) return list.data ?? [];
    return (list.data ?? []).filter(i => [i.invoiceNo, i.supplierName, String(i.receiptNo), ...i.lines.map(l => `${l.itemName} ${l.batchNumber}`)].join(' ').toLowerCase().includes(s));
  }, [list.data, search]);
  return (
    <div>
      <BackHeader title="فاکتورهای خرید" subtitle="رسیدهای ورود کالا با فاکتور" />
      <div className="relative mb-3">
        <Search className="absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <Input className="h-12 rounded-2xl pr-9" placeholder="شماره فاکتور، تامین‌کننده، دارو یا بچ" value={search} onChange={e => setSearch(e.target.value)} />
      </div>
      {list.isError ? <ErrorState onRetry={() => list.refetch()} /> : !list.data ? <ListSkeleton /> : rows.length ? (
        <div className="grid gap-2 lg:grid-cols-2">
          {rows.map(i => (
            <Card key={i.id} onClick={() => setOpen(i)} className="cursor-pointer">
              <div className="flex flex-wrap items-center gap-2">
                <b className="min-w-0 flex-1 truncate">رسید #{fa(i.receiptNo)} · {i.supplierName}</b>
                {i.fileCount > 0 && <Tag tone="info">{fa(i.fileCount)} پیوست</Tag>}
                {i.ocrUsed && <Tag tone="muted">خوانش خودکار</Tag>}
              </div>
              <div className="mt-1 text-xs text-muted-foreground">
                فاکتور {fa(i.invoiceNo)} · {isoToJalali(i.invoiceDate)} · {fa(i.lines.length)} قلم · {fa(i.packages)} بسته · {money(i.total)} تومان
              </div>
            </Card>
          ))}
        </div>
      ) : <Empty>{search ? 'نتیجه‌ای پیدا نشد' : 'هنوز فاکتوری ثبت نشده است'}</Empty>}
      <InvoiceDetail inv={open} onClose={() => setOpen(null)} />
    </div>
  );
}

import { createFileRoute } from '@tanstack/react-router';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { toast } from 'sonner';
import { Printer, Search } from 'lucide-react';
import { Button } from '@project/components/ui/button';
import { Input } from '@project/components/ui/input';
import { getReprintLabels, listLabelBatches } from '../../../lib/labels.functions';
import { useSession } from '../../../lib/session';
import { fa, isoToJalali } from '../../../lib/jalali';
import { BackHeader } from '../../../components/BackHeader';
import { ListSkeleton, RoleGate } from '../../../components/RoleGate';
import { ErrorState } from '../../../components/ds';
import { Card, Empty } from '../../../components/ui-bits';
import { LabelSheet } from '../../../components/LabelSheet';
import { ScanInput } from '../../../components/ScanInput';

export const Route = createFileRoute('/_app/more/labels')({
  component: () => (
    <RoleGate roles={['admin', 'keeper']}>
      <Labels />
    </RoleGate>
  ),
});

type Sheets = Awaited<ReturnType<typeof getReprintLabels>>;

function Labels() {
  const { q, locInfo } = useSession();
  const batches = useQuery({ queryKey: ['packages', 'label-batches', q.loc], queryFn: () => listLabelBatches({ data: q }) });
  const [search, setSearch] = useState('');
  const [serials, setSerials] = useState<string[]>([]);
  const [sheets, setSheets] = useState<Sheets | null>(null);
  const build = useMutation({
    mutationFn: (v: { batchId?: string; serials?: string[] }) => getReprintLabels({ data: { ...q, ...v } }),
    onSuccess: setSheets,
    onError: e => toast.error(e.message),
  });
  const rows = (batches.data ?? []).filter(b => b.itemName.includes(search) || b.batchNumber.includes(search.toUpperCase()));
  const addSerial = (code: string) => {
    const s = code.trim();
    if (!s) return;
    setSerials(list => (list.includes(s) ? list : [...list, s]));
  };
  return (
    <div>
      <BackHeader title="چاپ مجدد برچسب QR" subtitle={`بسته‌های موجود در ${locInfo.name}`} />
      {sheets ? (
        <div>
          <Button variant="outline" className="no-print h-11 rounded-xl" onClick={() => setSheets(null)}>بازگشت به انتخاب</Button>
          {sheets.map(s => <LabelSheet key={s.batchCode} {...s} />)}
        </div>
      ) : (
        <div className="space-y-4">
          <Card>
            <b className="text-sm">چاپ تکی یا چندتایی با سریال</b>
            <p className="mb-2 text-xs text-muted-foreground">سریال را تایپ یا QR بسته را اسکن کنید (مثلاً برچسب خراب شده).</p>
            <ScanInput continuous onCode={c => addSerial(c)} />
            {serials.length > 0 && (
              <div className="mt-2 flex flex-wrap items-center gap-2">
                {serials.map(s => (
                  <button key={s} onClick={() => setSerials(l => l.filter(x => x !== s))} className="max-w-[12rem] truncate rounded-full bg-muted px-3 py-1 font-mono text-sm" dir="ltr">{s} ×</button>
                ))}
                <Button className="h-10 rounded-xl" disabled={build.isPending} onClick={() => build.mutate({ serials })}><Printer className="h-4 w-4" /> ساخت {fa(serials.length)} برچسب</Button>
              </div>
            )}
          </Card>
          <div>
            <b className="text-sm">چاپ گروهی: همهٔ بسته‌های یک بچ</b>
            <div className="relative my-2">
              <Search className="absolute right-3 top-1/2 h-5 w-5 -translate-y-1/2 text-muted-foreground" />
              <Input value={search} onChange={e => setSearch(e.target.value)} placeholder="جستجوی دارو یا بچ" className="h-[52px] rounded-2xl pr-10" />
            </div>
            {batches.isError ? <ErrorState onRetry={() => batches.refetch()} /> : !batches.data ? <ListSkeleton /> : rows.length ? (
              <div className="grid gap-2 lg:grid-cols-2">
                {rows.map(b => (
                  <Card key={b.batchId} onClick={() => build.mutate({ batchId: b.batchId })}>
                    <div className="flex items-center gap-2"><b className="min-w-0 flex-1 truncate">{b.itemName}</b><span className="text-sm font-semibold">{fa(b.n)} بسته</span></div>
                    <div className="mt-1 text-xs text-muted-foreground">بچ {b.batchNumber} · انقضا {isoToJalali(b.expiryDate)}</div>
                  </Card>
                ))}
              </div>
            ) : <Empty>بسته‌ای در این محل نیست</Empty>}
          </div>
        </div>
      )}
    </div>
  );
}

import { createFileRoute, useNavigate } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { z } from 'zod';
import { toast } from 'sonner';
import { lookupCode } from '../../lib/ops.functions';
import { isAttendancePayload, parseAttendancePayload } from '../../lib/attendance';
import { useSession } from '../../lib/session';
import { dateTimeFa, fa, isoToJalali } from '../../lib/jalali';
import { SHIP_STATUS, type EffStatus } from '../../lib/constants';
import { Button } from '@project/components/ui/button';
import { Input } from '@project/components/ui/input';
import { Card, Empty, Row, Section, Serial, StatusTag, Tag } from '../../components/ui-bits';
import { ScanInput } from '../../components/ScanInput';
import { ListSkeleton } from '../../components/RoleGate';
import { PageHeader } from '../../components/BackHeader';
import { ScanLine } from 'lucide-react';
import { PackageCard } from '../../components/PackageCard';
import { ReprintDialog } from '../../components/ReprintDialog';

export const Route = createFileRoute('/_app/scan')({
  validateSearch: z.object({ code: z.string().optional() }),
  component: Scan,
});

type BatchPkg = { serial: string; serialNo: number; status: EffStatus; locationId: string };

function Scan() {
  const { q, loc, locInfo, can } = useSession();
  const { code } = Route.useSearch();
  const nav = useNavigate({ from: '/scan' });
  const rootNav = useNavigate();
  const res = useQuery({ queryKey: ['packages', 'lookup', code], queryFn: () => lookupCode({ data: { token: q.token, code: code! } }), enabled: Boolean(code), retry: false });
  const onCode = (c: string) => {
    // Section H: an attendance QR (raw AT- code, AT-code.token or /a/<code> link) goes to the attendance scan flow.
    if (isAttendancePayload(c)) {
      const p = parseAttendancePayload(c);
      if (p) {
        rootNav({ to: '/a/$code' as never, params: { code: p.code } as never, search: (p.token ? { t: p.token } : {}) as never });
        return;
      }
    }
    nav({ search: { code: c } });
  };
  return (
    <div className="space-y-3">
      <PageHeader icon={ScanLine} title="اسکن و رهگیری" subtitle="وضعیت، محل و تاریخچه هر بسته، بچ یا جعبه" />
      <ScanInput label="جستجو" placeholder="QR بسته، بچ (B-…) یا جعبه (BOX-…)" onCode={onCode} />
      {!code ? (
        <Empty>یک QR را اسکن کنید تا وضعیت، محل و تاریخچه کامل نمایش داده شود.</Empty>
      ) : res.isLoading ? (
        <ListSkeleton />
      ) : res.isError ? (
        <Empty>{res.error.message}</Empty>
      ) : res.data?.kind === 'package' ? (
        <PackageCard data={res.data} />
      ) : res.data?.kind === 'box' ? (
        <Card>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Serial>{res.data.box.code}</Serial>
            <Tag tone={res.data.box.status === 'partial' ? 'bad' : 'info'}>{SHIP_STATUS[res.data.box.status]}</Tag>
          </div>
          <div className="mt-1 text-sm">
            {res.data.box.from} ← {res.data.box.to}
          </div>
          <div className="text-xs text-muted-foreground">ارسال {dateTimeFa(res.data.box.sentAt)} · دریافت {dateTimeFa(res.data.box.receivedAt)}</div>
          <div className="mt-2">
            {res.data.box.packages.map(p => (
              <Row key={p.id} aside={<StatusTag status={p.status} />}>
                <button className="text-right" onClick={() => nav({ search: { code: p.serial } })}>
                  {p.itemName} · <Serial>{p.serial}</Serial>
                </button>
              </Row>
            ))}
          </div>
        </Card>
      ) : res.data?.kind === 'batch' ? (
        <Card>
          <div className="flex flex-wrap items-center gap-2">
            <b>{res.data.batch.itemName}</b>
            {res.data.batch.recalled && <StatusTag status="recalled" />}
          </div>
          <div className="text-sm text-muted-foreground">
            بچ <span dir="ltr" className="font-mono">{res.data.batch.batchNumber}</span> · انقضا {isoToJalali(res.data.batch.expiryDate)} · {fa(res.data.batch.packages.length)} بسته
          </div>
          <Section title="بسته‌های این بچ">
            {res.data.batch.packages.map(p => (
              <Row key={p.id} aside={<StatusTag status={p.status} />}>
                <button className="text-right" onClick={() => nav({ search: { code: p.serial } })}>
                  <Serial>{p.serial}</Serial> · {p.locationName}
                </button>
              </Row>
            ))}
          </Section>
          {can('admin', 'keeper') && res.data.batch.packages.some(p => p.locationId === loc) && (
            <BatchReprint key={code} packages={res.data.batch.packages} loc={loc} locName={locInfo.name} />
          )}
        </Card>
      ) : null}
    </div>
  );
}

/** C1: reprint all / a row range / individually selected packages of a batch (current location only). */
function BatchReprint({ packages, loc, locName }: { packages: BatchPkg[]; loc: string; locName: string }) {
  const local = packages.filter(p => p.locationId === loc).sort((a, b) => a.serialNo - b.serialNo);
  const [picked, setPicked] = useState<string[]>([]);
  const [fromRow, setFromRow] = useState('');
  const [toRow, setToRow] = useState('');
  const [dialog, setDialog] = useState<{ serials: string[]; title: string } | null>(null);
  const toggle = (serial: string) => setPicked(l => (l.includes(serial) ? l.filter(x => x !== serial) : [...l, serial]));
  const pickRange = () => {
    const a = Number(fromRow);
    const b = Number(toRow);
    if (!Number.isInteger(a) || !Number.isInteger(b) || a < 1 || b < a || b > local.length) {
      toast.error(`بازه را درست وارد کنید: از ردیف ۱ تا ${fa(local.length)}`);
      return;
    }
    setDialog({ serials: local.slice(a - 1, b).map(p => p.serial), title: `چاپ بازهٔ ردیف ${fa(a)} تا ${fa(b)}` });
  };
  return (
    <div className="mt-3 border-t pt-3">
      <b className="text-sm">چاپ مجدد برچسب در {locName}</b>
      <p className="mb-2 text-xs text-muted-foreground">از {fa(local.length)} بستهٔ این بچ که در محل جاری هستند؛ برای چاپ، چاپگر برچسب یا A4 را انتخاب کنید.</p>
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" className="h-[52px] rounded-2xl" onClick={() => setDialog({ serials: local.map(p => p.serial), title: `چاپ همهٔ ${fa(local.length)} برچسب این بچ` })}>
          چاپ همه
        </Button>
        <Button variant="outline" className="h-[52px] rounded-2xl" disabled={!picked.length} onClick={() => setDialog({ serials: picked, title: `چاپ ${fa(picked.length)} برچسب انتخاب‌شده` })}>
          چاپ انتخاب‌شده‌ها ({fa(picked.length)})
        </Button>
      </div>
      <div className="mt-2 flex flex-wrap items-end gap-2">
        <label className="w-28">
          <span className="mb-1 block text-xs text-muted-foreground">از ردیف</span>
          <Input type="number" inputMode="numeric" aria-label="از ردیف" value={fromRow} onChange={e => setFromRow(e.target.value)} className="h-12 rounded-xl" />
        </label>
        <label className="w-28">
          <span className="mb-1 block text-xs text-muted-foreground">تا ردیف</span>
          <Input type="number" inputMode="numeric" aria-label="تا ردیف" value={toRow} onChange={e => setToRow(e.target.value)} className="h-12 rounded-xl" />
        </label>
        <Button variant="outline" className="h-[52px] rounded-2xl" onClick={pickRange}>چاپ بازه</Button>
      </div>
      <div className="mt-3 max-h-64 overflow-y-auto rounded-xl border">
        {local.map((p, i) => (
          <label key={p.serial} className="flex min-h-[44px] cursor-pointer items-center gap-2 border-b px-3 py-1 text-sm last:border-b-0">
            <input type="checkbox" aria-label={`انتخاب بسته ${p.serial}`} checked={picked.includes(p.serial)} onChange={() => toggle(p.serial)} className="h-5 w-5 accent-primary" />
            <span className="text-xs text-muted-foreground">ردیف {fa(i + 1)}</span>
            <Serial>{p.serial}</Serial>
            <StatusTag status={p.status} />
          </label>
        ))}
      </div>
      <ReprintDialog open={!!dialog} onClose={() => setDialog(null)} title={dialog?.title ?? ''} serials={dialog?.serials ?? []} />
    </div>
  );
}

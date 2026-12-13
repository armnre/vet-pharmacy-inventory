import { createFileRoute, useNavigate } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { z } from 'zod';
import { lookupCode } from '../../lib/ops.functions';
import { useSession } from '../../lib/session';
import { dateTimeFa, fa, isoToJalali } from '../../lib/jalali';
import { SHIP_STATUS } from '../../lib/constants';
import { Card, Empty, Row, Section, Serial, StatusTag, Tag } from '../../components/ui-bits';
import { ScanInput } from '../../components/ScanInput';
import { ListSkeleton } from '../../components/RoleGate';
import { PageHeader } from '../../components/BackHeader';
import { ScanLine } from 'lucide-react';
import { PackageCard } from '../../components/PackageCard';

export const Route = createFileRoute('/_app/scan')({
  validateSearch: z.object({ code: z.string().optional() }),
  component: Scan,
});

function Scan() {
  const { q } = useSession();
  const { code } = Route.useSearch();
  const nav = useNavigate({ from: '/scan' });
  const res = useQuery({ queryKey: ['packages', 'lookup', code], queryFn: () => lookupCode({ data: { token: q.token, code: code! } }), enabled: Boolean(code), retry: false });
  return (
    <div className="space-y-3">
      <PageHeader icon={ScanLine} title="اسکن و رهگیری" subtitle="وضعیت، محل و تاریخچه هر بسته، بچ یا جعبه" />
      <ScanInput label="جستجو" placeholder="QR بسته، بچ (B-…) یا جعبه (BOX-…)" onCode={c => nav({ search: { code: c } })} />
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
        </Card>
      ) : null}
    </div>
  );
}

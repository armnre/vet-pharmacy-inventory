import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { useState } from 'react';
import { toast } from 'sonner';
import { ChevronDown, FileText } from 'lucide-react';
import { Button } from '@project/components/ui/button';
import { Input } from '@project/components/ui/input';
import { decideRequest, editRequest, getRequestFile, listRequestFiles, prepareRequest, type getRequests } from '../../lib/requests.functions';
import { useSession } from '../../lib/session';
import { dateTimeFa, fa, normDigits } from '../../lib/jalali';
import { REQ_STATUS } from '../../lib/constants';
import { openDataUrl } from '../invoice/files';
import { Card, Tag } from '../ui-bits';

export type Req = Awaited<ReturnType<typeof getRequests>>['mine'][number];
const tone = (s: string) => (s === 'rej' || s === 'cancel' ? 'bad' : s === 'done' ? 'ok' : s === 'new' ? 'warn' : 'info');

export function RequestCard({ r, side, canDecide }: { r: Req; side: 'in' | 'out'; canDecide: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <Card>
      <button type="button" className="flex w-full items-start gap-2 text-right" onClick={() => setOpen(!open)}>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2"><b>{side === 'in' ? r.from : `به ${r.to}`}</b><Tag tone={tone(r.status)}>{REQ_STATUS[r.status] ?? r.status}</Tag>{r.partial && !['rej', 'cancel'].includes(r.status) && <Tag tone="warn">تایید جزئی</Tag>}</div>
          <div className="mt-1 text-sm">{r.itemName} × {fa(r.approvedQty ?? r.quantity)} بسته{r.approvedQty != null && r.approvedQty !== r.quantity && <span className="text-xs text-muted-foreground"> (درخواستی {fa(r.quantity)})</span>}</div>
          <div className="text-xs text-muted-foreground">#{fa(r.no)} · {dateTimeFa(r.createdAt)}{r.groupId ? ' · بخشی از درخواست چندقلمی' : ''}{r.fileCount ? ' · دارای نسخه' : ''}</div>
        </div>
        <ChevronDown className={`h-5 w-5 shrink-0 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && <RequestDetail r={r} side={side} canDecide={canDecide} />}
    </Card>
  );
}

function RequestDetail({ r, side, canDecide }: { r: Req; side: 'in' | 'out'; canDecide: boolean }) {
  const { q } = useSession();
  return (
    <div className="mt-3 space-y-2 border-t pt-3 text-sm">
      <ol className="space-y-1 text-xs">
        <li>• ثبت توسط {r.staffName || '—'} از {r.from} · {dateTimeFa(r.createdAt)}</li>
        {r.note && <li className="text-muted-foreground">توضیح: {r.note}</li>}
        {r.decidedBy && <li>• {r.status === 'rej' ? 'رد' : 'تایید'} توسط {r.decidedBy} · {dateTimeFa(r.decidedAt)}{r.decisionNote ? ` — ${r.decisionNote}` : ''}</li>}
        {r.status === 'cancel' && <li>• لغو توسط درخواست‌کننده · {dateTimeFa(r.updatedAt)}</li>}
        {['prep', 'sent', 'done'].includes(r.status) && <li>• وضعیت فعلی: {REQ_STATUS[r.status]}</li>}
      </ol>
      {r.fileCount > 0 && <Files id={r.id} q={q} />}
      {side === 'in' && canDecide && (r.status === 'new' || r.status === 'ok') && <DecideBox r={r} />}
      {side === 'out' && r.status === 'new' && <EditBox r={r} />}
    </div>
  );
}

function Files({ id, q }: { id: string; q: { token: string; loc: string } }) {
  const files = useQuery({ queryKey: ['requests', 'files', id], queryFn: () => listRequestFiles({ data: { ...q, requestId: id } }) });
  const get = useMutation({ mutationFn: (fileId: string) => getRequestFile({ data: { ...q, requestId: id, fileId } }), onSuccess: f => openDataUrl(f.data), onError: e => toast.error(e.message) });
  return (
    <div className="flex flex-wrap gap-2">
      {files.data?.map(f => <Button key={f.id} variant="outline" size="sm" className="rounded-xl" disabled={get.isPending} onClick={() => get.mutate(f.id)}><FileText className="h-4 w-4" /> {f.name}</Button>)}
    </div>
  );
}

function useAct<T>(fn: (v: T) => Promise<unknown>, msg: string) {
  const qc = useQueryClient();
  return useMutation({ mutationFn: fn, onSuccess: () => { toast.success(msg); return qc.invalidateQueries({ queryKey: ['requests'] }); }, onError: e => toast.error(e.message) });
}

function DecideBox({ r }: { r: Req }) {
  const { q } = useSession();
  const nav = useNavigate();
  const [qty, setQty] = useState(String(r.approvedQty ?? r.quantity));
  const [note, setNote] = useState('');
  const n = Number(normDigits(qty));
  const decide = useAct((decision: 'approve' | 'reject') => decideRequest({ data: { ...q, requestId: r.id, decision, approvedQty: decision === 'approve' ? n : undefined, note } }), 'ثبت شد');
  const prep = useAct(() => prepareRequest({ data: { ...q, requestId: r.id } }).then(() => nav({ to: '/out', search: { tab: 'send' } })), 'جعبه برای این درخواست باز شد');
  return (
    <div className="space-y-2 rounded-2xl bg-muted/50 p-2">
      <div className="flex gap-2">
        <Input className="h-11 w-28 rounded-xl" inputMode="numeric" value={qty} onChange={e => setQty(e.target.value)} aria-label="تعداد تاییدی" />
        <Input className="h-11 flex-1 rounded-xl" value={note} onChange={e => setNote(e.target.value)} placeholder="یادداشت / علت رد" />
      </div>
      <div className="flex flex-wrap gap-2">
        {r.status === 'new' && <Button className="h-11 flex-1 rounded-xl" disabled={!(n > 0) || decide.isPending} onClick={() => decide.mutate('approve')}>تایید{n !== r.quantity ? ' با تعداد جدید' : ''}</Button>}
        {r.status === 'ok' && <Button className="h-11 flex-1 rounded-xl" disabled={prep.isPending} onClick={() => prep.mutate(undefined)}>آماده‌سازی و بستن جعبه</Button>}
        <Button variant="outline" className="h-11 flex-1 rounded-xl text-destructive" disabled={!note.trim() || decide.isPending} onClick={() => decide.mutate('reject')}>رد</Button>
      </div>
      {!note.trim() && <p className="text-xs text-muted-foreground">برای رد، علت را در یادداشت بنویسید.</p>}
    </div>
  );
}

function EditBox({ r }: { r: Req }) {
  const { q } = useSession();
  const [qty, setQty] = useState(String(r.quantity));
  const [note, setNote] = useState(r.note);
  const n = Number(normDigits(qty));
  const save = useAct(() => editRequest({ data: { ...q, requestId: r.id, quantity: n, note } }), 'درخواست ویرایش شد');
  const cancel = useAct(() => editRequest({ data: { ...q, requestId: r.id, cancel: true } }), 'درخواست لغو شد');
  return (
    <div className="space-y-2 rounded-2xl bg-muted/50 p-2">
      <div className="flex gap-2">
        <Input className="h-11 w-28 rounded-xl" inputMode="numeric" value={qty} onChange={e => setQty(e.target.value)} aria-label="تعداد" />
        <Input className="h-11 flex-1 rounded-xl" value={note} onChange={e => setNote(e.target.value)} placeholder="توضیح" />
      </div>
      <div className="flex gap-2">
        <Button className="h-11 flex-1 rounded-xl" disabled={!(n > 0) || save.isPending} onClick={() => save.mutate(undefined)}>ذخیره تغییرات</Button>
        <Button variant="outline" className="h-11 flex-1 rounded-xl text-destructive" disabled={cancel.isPending} onClick={() => cancel.mutate(undefined)}>لغو درخواست</Button>
      </div>
    </div>
  );
}

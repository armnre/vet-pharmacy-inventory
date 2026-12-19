import { ErrorState } from '../ds';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { getRequests } from '../../lib/requests.functions';
import { useSession } from '../../lib/session';
import { fa } from '../../lib/jalali';
import { Empty, Section } from '../ui-bits';
import { ListSkeleton } from '../RoleGate';
import { NewRequestForm } from '../requests/NewRequestForm';
import { RequestCard, type Req } from '../requests/RequestCard';

const FILTERS = [
  { id: 'open', label: 'باز', match: (s: string) => ['new', 'ok', 'prep', 'sent'].includes(s) },
  { id: 'done', label: 'تکمیل‌شده', match: (s: string) => s === 'done' },
  { id: 'closed', label: 'رد/لغو', match: (s: string) => s === 'rej' || s === 'cancel' },
  { id: 'all', label: 'همه', match: () => true },
];

export function RequestsTab() {
  const { q } = useSession();
  const data = useQuery({ queryKey: ['requests', q.loc], queryFn: () => getRequests({ data: q }) });
  const [filter, setFilter] = useState('open');
  const [onlyMe, setOnlyMe] = useState(false);
  if (data.isError) return <ErrorState onRetry={() => data.refetch()} />;
  if (!data.data) return <ListSkeleton />;
  const { incoming, canRequest, canDecide, sources, meId } = data.data;
  const mine = onlyMe ? data.data.mine.filter(r => r.staffId === meId) : data.data.mine;
  const match = FILTERS.find(f => f.id === filter)!.match;
  const list = (rs: Req[], side: 'in' | 'out') =>
    rs.filter(r => match(r.status)).map(r => <RequestCard key={r.id} r={r} side={side} canDecide={canDecide} />);
  const inList = list(incoming, 'in');
  const outList = list(mine, 'out');
  return (
    <div>
      {canRequest ? (
        <NewRequestForm sources={sources} />
      ) : (
        <div className="rounded-2xl border border-dashed border-border bg-muted/40 p-4 text-sm text-muted-foreground">
          {canDecide
            ? 'این محل خودش تأمین‌کننده است؛ درخواست‌هایی که شعبه‌ها و مزرعه‌ها می‌فرستند پایین همین صفحه می‌آیند و می‌توانید تأیید، رد یا تعدادشان را کم و زیاد کنید. برای ثبت درخواست، از بالای صفحه محل یک شعبه یا مزرعه را انتخاب کنید.'
            : 'نقش شما اجازهٔ ثبت درخواست دارو ندارد. مدیر می‌تواند از «نقش‌ها» این اجازه را بدهد.'}
        </div>
      )}
      <div className="mt-4 flex flex-wrap gap-2">
        {FILTERS.map(f => (
          <button key={f.id} type="button" onClick={() => setFilter(f.id)} className={`rounded-full px-3 py-1.5 text-sm ${filter === f.id ? 'bg-primary text-primary-foreground' : 'bg-muted'}`}>
            {f.label}
          </button>
        ))}
        {data.data.mine.length > 0 && (
          <button type="button" aria-pressed={onlyMe} onClick={() => setOnlyMe(!onlyMe)} className={`rounded-full border px-3 py-1.5 text-sm ${onlyMe ? 'border-primary bg-primary/10 text-primary' : 'border-border'}`}>
            فقط درخواست‌های من
          </button>
        )}
      </div>
      {incoming.length > 0 && (
        <Section title={`درخواست‌های رسیده به این محل (${fa(inList.length)})`}>
          {inList.length ? <div className="space-y-2">{inList}</div> : <Empty>موردی نیست</Empty>}
        </Section>
      )}
      {(canRequest || mine.length > 0) && (
        <Section title={`درخواست‌های ارسالی این محل (${fa(outList.length)})`}>
          {outList.length ? <div className="space-y-2">{outList}</div> : <Empty>موردی نیست</Empty>}
        </Section>
      )}
    </div>
  );
}

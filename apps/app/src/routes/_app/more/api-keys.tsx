import { createFileRoute } from '@tanstack/react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { toast } from 'sonner';
import { Copy, KeyRound } from 'lucide-react';
import { Button } from '@project/components/ui/button';
import { Input } from '@project/components/ui/input';
import { createApiKey, listApiKeys, revokeApiKey } from '../../../lib/apikeys.functions';
import { useSession } from '../../../lib/session';
import { dateTimeFa } from '../../../lib/jalali';
import { BackHeader } from '../../../components/BackHeader';
import { ListSkeleton, RoleGate } from '../../../components/RoleGate';
import { ErrorState } from '../../../components/ds';
import { Card, Empty, Section, Tag } from '../../../components/ui-bits';
import { Checkbox } from '../../../components/Checkbox';
import { useConfirm } from '../../../components/useConfirm';

export const Route = createFileRoute('/_app/more/api-keys')({
  component: () => (
    <RoleGate roles={['admin']}>
      <ApiKeys />
    </RoleGate>
  ),
});

const SCOPES = [
  { v: 'stock:read', l: 'خواندن موجودی — GET /api/v1/stock' },
  { v: 'items:read', l: 'خواندن کاتالوگ — GET /api/v1/items' },
  { v: 'purchases:read', l: 'خواندن سفارش‌های خرید — GET /api/v1/purchase-orders' },
] as const;
type Scope = (typeof SCOPES)[number]['v'];

function ApiKeys() {
  const { q } = useSession();
  const qc = useQueryClient();
  const [dialog, ask] = useConfirm();
  const keys = useQuery({ queryKey: ['apiKeys'], queryFn: () => listApiKeys({ data: { token: q.token } }) });
  const [name, setName] = useState('');
  const [scopes, setScopes] = useState<Scope[]>(['stock:read']);
  const [shown, setShown] = useState('');
  const create = useMutation({
    mutationFn: () => createApiKey({ data: { token: q.token, name: name.trim(), scopes } }),
    onSuccess: r => {
      setShown(r.key);
      setName('');
      return qc.invalidateQueries({ queryKey: ['apiKeys'] });
    },
    onError: e => toast.error(e.message),
  });
  const revoke = useMutation({ mutationFn: (id: string) => revokeApiKey({ data: { token: q.token, id } }), onSuccess: () => qc.invalidateQueries({ queryKey: ['apiKeys'] }), onError: e => toast.error(e.message) });
  const toggle = (s: Scope) => setScopes(c => (c.includes(s) ? c.filter(x => x !== s) : [...c, s]));
  return (
    <div>
      <BackHeader title="کلیدهای API" subtitle="اتصال سامانه‌های دیگر با هدر Authorization: Bearer" />
      <Card className="mb-3">
        <Input className="h-[52px] rounded-2xl" placeholder="نام کلید (مثلاً حسابداری)" value={name} onChange={e => setName(e.target.value)} />
        <div className="mt-2 space-y-1">{SCOPES.map(s => <button key={s.v} type="button" onClick={() => toggle(s.v)} className="flex min-h-[52px] w-full items-center gap-3 text-right text-sm"><Checkbox checked={scopes.includes(s.v)} label={s.l} />{s.l}</button>)}</div>
        <Button className="mt-2 h-12 w-full rounded-2xl" disabled={name.trim().length < 2 || !scopes.length || create.isPending} onClick={() => create.mutate()}><KeyRound className="h-4 w-4" /> ساخت کلید</Button>
        {shown && (
          <div className="mt-3 rounded-2xl bg-warning-soft p-3 text-sm">
            <p className="mb-2 font-semibold">کلید فقط همین یک بار نمایش داده می‌شود:</p>
            <div className="flex items-center gap-2"><code dir="ltr" className="min-w-0 flex-1 break-all text-xs">{shown}</code><Button variant="outline" className="h-10 rounded-xl" onClick={() => navigator.clipboard.writeText(shown).then(() => toast.success('کپی شد'))}><Copy className="h-4 w-4" /></Button></div>
          </div>
        )}
      </Card>
      <Section title="کلیدها">
        {keys.isError ? <ErrorState onRetry={() => keys.refetch()} /> : !keys.data ? <ListSkeleton /> : keys.data.length ? (
          <div className="space-y-2">{keys.data.map(k => (
            <Card key={k.id} className={k.active ? '' : 'opacity-60'}>
              <div className="flex flex-wrap items-center gap-2"><b className="min-w-0 flex-1 truncate">{k.name}</b><code dir="ltr" className="text-xs">{k.prefix}…</code>{k.active ? <Button variant="outline" className="h-9 rounded-xl" onClick={() => ask({ title: `ابطال کلید «${k.name}»؟`, confirm: 'ابطال', onConfirm: () => revoke.mutateAsync(k.id) })}>ابطال</Button> : <Tag tone="muted">باطل</Tag>}</div>
              <div className="mt-1 text-xs text-muted-foreground" dir="ltr">{k.scopes.join(', ')}</div>
              <div className="text-xs text-muted-foreground">آخرین استفاده: {k.lastUsedAt ? dateTimeFa(k.lastUsedAt) : 'هرگز'}</div>
            </Card>
          ))}</div>
        ) : <Empty>کلیدی ساخته نشده</Empty>}
      </Section>
      {dialog}
    </div>
  );
}

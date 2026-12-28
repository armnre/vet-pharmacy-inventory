import { createFileRoute } from '@tanstack/react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Button } from '@project/components/ui/button';
import { listNotifications, markNotificationsRead } from '../../../lib/compliance.functions';
import { useSession } from '../../../lib/session';
import { dateTimeFa } from '../../../lib/jalali';
import { BackHeader } from '../../../components/BackHeader';
import { ListSkeleton } from '../../../components/RoleGate';
import { ErrorState } from '../../../components/ds';
import { Card, Empty, Tag } from '../../../components/ui-bits';

export const Route = createFileRoute('/_app/more/notifications')({ component: Notifications });

const TONE = { bad: 'bad', warn: 'warn', info: 'info' } as const;

function Notifications() {
  const { q } = useSession();
  const qc = useQueryClient();
  const list = useQuery({ queryKey: ['notifications'], queryFn: () => listNotifications({ data: { token: q.token } }) });
  const unread = (list.data ?? []).filter(n => !n.read).map(n => n.id);
  const mark = useMutation({
    mutationFn: (ids: string[]) => markNotificationsRead({ data: { token: q.token, ids } }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['notifications'] }),
    onError: e => toast.error(e.message),
  });
  return (
    <div>
      <BackHeader title="اعلان‌ها" subtitle="کمبود، انقضای نزدیک و درخواست‌ها" action={unread.length > 0 && <Button variant="outline" className="h-[52px] rounded-xl" disabled={mark.isPending} onClick={() => mark.mutate(unread.slice(0, 200))}>خواندن همه</Button>} />
      {list.isError ? <ErrorState onRetry={() => list.refetch()} /> : !list.data ? <ListSkeleton /> : list.data.length ? (
        <div className="space-y-2">
          {list.data.map(n => (
            <Card key={n.id} onClick={n.read ? undefined : () => mark.mutate([n.id])} className={n.read ? 'opacity-60' : ''}>
              <div className="flex items-center gap-2">
                {!n.read && <span role="img" aria-label="خوانده‌نشده" className="h-2 w-2 shrink-0 rounded-full bg-primary" />}
                <b className="min-w-0 flex-1 truncate">{n.title}</b>
                <Tag tone={TONE[n.severity as keyof typeof TONE] ?? 'info'}>{n.kind === 'low' ? 'کمبود' : n.kind === 'request' ? 'درخواست' : n.kind === 'attendance' ? 'حضور' : 'انقضا'}</Tag>
              </div>
              <div className="mt-1 text-xs text-muted-foreground">{n.body} · {dateTimeFa(n.createdAt)}</div>
            </Card>
          ))}
        </div>
      ) : <Empty>اعلانی نیست</Empty>}
    </div>
  );
}

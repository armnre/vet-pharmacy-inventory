import { createFileRoute, useNavigate } from '@tanstack/react-router';
import { z } from 'zod';
import { cn } from '@project/components/lib/utils';
import { useSession } from '../../lib/session';
import { RoleGate } from '../../components/RoleGate';
import { UseTab } from '../../components/out/UseTab';
import { SendTab } from '../../components/out/SendTab';
import { InboundTab } from '../../components/out/InboundTab';
import { RequestsTab } from '../../components/out/RequestsTab';

const TABS = [
  { k: 'use', label: 'مصرف داخلی' },
  { k: 'send', label: 'ارسال جعبه' },
  { k: 'receive', label: 'دریافت جعبه' },
  { k: 'requests', label: 'درخواست' },
] as const;

export const Route = createFileRoute('/_app/out')({
  validateSearch: z.object({ tab: z.enum(['use', 'send', 'receive', 'requests']).optional() }),
  component: () => (
    <RoleGate roles={['admin', 'keeper', 'branch']}>
      <Out />
    </RoleGate>
  ),
});

function Out() {
  const { can } = useSession();
  const { tab = 'use' } = Route.useSearch();
  const nav = useNavigate({ from: '/out' });
  const tabs = TABS.filter(t => t.k !== 'send' || can('admin', 'keeper'));
  const cur = tabs.some(t => t.k === tab) ? tab : 'use';
  return (
    <div>
      <div className="mb-4 grid grid-cols-4 gap-1.5 rounded-2xl bg-muted p-1.5" style={{ gridTemplateColumns: `repeat(${tabs.length}, minmax(0, 1fr))` }}>
        {tabs.map(t => (
          <button
            key={t.k}
            onClick={() => nav({ search: { tab: t.k } })}
            className={cn('min-h-[48px] rounded-xl px-1 text-[13px] font-semibold transition', cur === t.k ? 'bg-card text-primary shadow-sm' : 'text-muted-foreground')}
          >
            {t.label}
          </button>
        ))}
      </div>
      {cur === 'use' && <UseTab />}
      {cur === 'send' && <SendTab />}
      {cur === 'receive' && <InboundTab />}
      {cur === 'requests' && <RequestsTab />}
    </div>
  );
}

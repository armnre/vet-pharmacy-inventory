import { Navigate, createFileRoute, useNavigate } from '@tanstack/react-router';
import { z } from 'zod';
import { cn } from '@project/components/lib/utils';
import { ClipboardList, Send, Syringe } from 'lucide-react';
import { useSession } from '../../lib/session';
import { RoleGate } from '../../components/RoleGate';
import { UseTab } from '../../components/out/UseTab';
import { SendTab } from '../../components/out/SendTab';
import { PageHeader } from '../../components/BackHeader';
import { PackageMinus } from 'lucide-react';
import { RequestsTab } from '../../components/out/RequestsTab';

const TABS = [
  { k: 'use', label: 'ثبت مصرف', icon: Syringe },
  { k: 'send', label: 'ارسال جعبه', icon: Send },
  { k: 'requests', label: 'درخواست دارو از انبار', icon: ClipboardList },
] as const;

export const Route = createFileRoute('/_app/out')({
  validateSearch: z.object({ tab: z.enum(['use', 'send', 'receive', 'requests']).optional(), code: z.string().optional() }),
  component: () => (
    <RoleGate roles={['admin', 'keeper', 'branch']}>
      <Out />
    </RoleGate>
  ),
});

function Out() {
  const { can } = useSession();
  const { tab = 'use', code } = Route.useSearch();
  const nav = useNavigate({ from: '/out' });
  if (tab === 'receive') return <Navigate to="/receive" search={{ mode: 'box' }} replace />;
  const tabs = TABS.filter(t => t.k !== 'send' || can('admin', 'keeper'));
  const cur = tabs.some(t => t.k === tab) ? tab : 'use';
  return (
    <div>
      <PageHeader icon={PackageMinus} title="خروج و جابه‌جایی" subtitle="ثبت مصرف، ارسال جعبه و درخواست دارو از انبار" />
      <div className="mb-4 grid grid-cols-4 gap-1.5 rounded-2xl bg-muted p-1.5" style={{ gridTemplateColumns: `repeat(${tabs.length}, minmax(0, 1fr))` }}>
        {tabs.map(t => (
          <button
            key={t.k}
            onClick={() => nav({ search: { tab: t.k } })}
            className={cn('flex min-h-[56px] flex-col items-center justify-center gap-1 rounded-xl px-1 text-[12px] font-semibold transition', cur === t.k ? 'bg-card text-primary shadow-sm' : 'text-muted-foreground')}
          >
            <t.icon className="h-[18px] w-[18px]" />
            {t.label}
          </button>
        ))}
      </div>
      {cur === 'use' && <UseTab initialCode={code} />}
      {cur === 'send' && <SendTab />}
      {cur === 'requests' && <RequestsTab />}
    </div>
  );
}
